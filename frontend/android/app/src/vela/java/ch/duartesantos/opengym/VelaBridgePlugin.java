package ch.duartesantos.opengym;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.xiaomi.xms.wearable.Wearable;
import com.xiaomi.xms.wearable.auth.AuthApi;
import com.xiaomi.xms.wearable.auth.Permission;
import com.xiaomi.xms.wearable.message.MessageApi;
import com.xiaomi.xms.wearable.node.NodeApi;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import org.json.JSONTokener;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/** Local Xiaomi transport for the existing OpenGym watch sync protocol. */
@CapacitorPlugin(name = "VelaBridge")
public final class VelaBridgePlugin extends Plugin {
    private static final String TAG = "OpenGymVela";
    private static final String QUEUE = "events";
    private static final int CHUNK_SIZE = 600;
    private static final int MAX_SNAPSHOT = CHUNK_SIZE * 256;
    private static final long CHECK_MS = 5000;

    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable checkNodes = this::checkNodes;
    private final Set<String> requestedPermissions = new HashSet<>();
    private SharedPreferences disk;
    private AuthApi auth;
    private MessageApi messages;
    private NodeApi nodes;
    private String listeningNode;
    private boolean checking;
    private boolean closed;
    private long nextStamp;
    private long sending;
    private String waiting;

    @Override public void load() {
        Context context = getContext().getApplicationContext();
        disk = context.getSharedPreferences("vela_watch", Context.MODE_PRIVATE);
        nextStamp = disk.getLong("snapshotStamp", 0);
        auth = Wearable.getAuthApi(context);
        nodes = Wearable.getNodeApi(context);
        messages = Wearable.getMessageApi(context);
        main.post(checkNodes);
    }

    private void checkNodes() {
        if (closed) return;
        main.removeCallbacks(checkNodes);
        main.postDelayed(checkNodes, CHECK_MS);
        if (checking) return;
        checking = true;
        nodes.getConnectedNodes().addOnSuccessListener(devices -> main.post(() -> {
            if (closed) return;
            String node = devices.isEmpty() ? null : devices.get(0).id;
            if (node == null || node.equals(listeningNode)) {
                checking = false;
                if (node == null) disconnect();
                return;
            }
            disconnect();
            authorize(node);
        })).addOnFailureListener(error -> main.post(() -> {
            checking = false;
            disconnect();
        }));
    }

    private void authorize(String node) {
        auth.checkPermission(node, Permission.DEVICE_MANAGER)
            .addOnSuccessListener(granted -> main.post(() -> {
                if (closed) return;
                if (Boolean.TRUE.equals(granted)) { listen(node); return; }
                if (!getActivity().hasWindowFocus() || !requestedPermissions.add(node)) {
                    checking = false;
                    return;
                }
                auth.requestPermission(node, Permission.DEVICE_MANAGER)
                    .addOnSuccessListener(permissions -> main.post(() -> {
                        if (closed) return;
                        if (permissions != null) for (Permission permission : permissions) {
                            if (Permission.DEVICE_MANAGER.getName().equals(permission.getName())) {
                                listen(node);
                                return;
                            }
                        }
                        checking = false;
                    }))
                    .addOnFailureListener(error -> linkFailure("Xiaomi device permission unavailable", error));
            }))
            .addOnFailureListener(error -> linkFailure("Could not check Xiaomi device permission", error));
    }

    private void listen(String node) {
        messages.addListener(node, (id, data) -> main.post(() -> receive(id, data)))
            .addOnSuccessListener(ignored -> main.post(() -> {
                checking = false;
                if (closed) { messages.removeListener(node); return; }
                listeningNode = node;
                notifyListeners("watchState", new JSObject());
            }))
            .addOnFailureListener(error -> linkFailure("Xiaomi message listener unavailable", error));
    }

    private void linkFailure(String message, Exception error) {
        main.post(() -> { checking = false; Log.w(TAG, message, error); });
    }

    private void disconnect() {
        if (listeningNode == null) return;
        messages.removeListener(listeningNode);
        listeningNode = null;
        sending = 0;
        waiting = null;
        if (!closed) notifyListeners("watchState", new JSObject());
    }

    @Override protected void handleOnResume() { main.post(checkNodes); }

    @Override protected void handleOnDestroy() {
        main.post(() -> {
            closed = true;
            main.removeCallbacks(checkNodes);
            disconnect();
        });
    }

    private void receive(String node, byte[] data) {
        if (listeningNode == null || !listeningNode.equals(node) || data == null || data.length > 8192) return;
        try {
            Object raw = new JSONTokener(new String(data, StandardCharsets.UTF_8)).nextValue();
            JSONObject msg = raw instanceof JSONObject ? (JSONObject) raw : new JSONObject(String.valueOf(raw));
            if (msg.optInt("v") != 1) return;
            if ("hello".equals(msg.optString("kind"))) {
                notifyListeners("watchState", new JSObject());
                return;
            }
            if (!"events".equals(msg.optString("kind"))) return;
            JSONArray incoming = msg.optJSONArray("events");
            if (incoming == null || incoming.length() > 8) return;
            JSONArray queue = readQueue();
            for (int i = 0; i < incoming.length(); i++) {
                JSONObject event = incoming.optJSONObject(i);
                if (event == null || !event.optString("id").matches("vela-[a-z0-9-]{1,84}") ||
                    event.optString("wid").isEmpty() || event.optLong("at") <= 0 || event.optLong("seq") <= 0) continue;
                String type = event.optString("type");
                if (!"setDone".equals(type) && !"rest".equals(type)) continue;
                JSONArray next = WatchEventQueue.add(queue, event.toString(), event.optLong("seq"));
                if (next != null) queue = next;
            }
            if (disk.edit().putString(QUEUE, queue.toString()).commit()) notifyListeners("watchEvent", new JSObject());
        } catch (JSONException ignored) {
            // The same wearable SDK can carry messages for different app versions.
        }
    }

    private JSONArray readQueue() { return WatchEventQueue.parse(disk.getString(QUEUE, "")); }

    @PluginMethod public void status(PluginCall call) {
        main.post(() -> {
            boolean linked = listeningNode != null;
            call.resolve(new JSObject().put("paired", linked).put("installed", linked));
        });
    }

    @PluginMethod public void drain(PluginCall call) {
        main.post(() -> call.resolve(new JSObject().put("events", WatchEventQueue.events(readQueue()))));
    }

    @PluginMethod public void ack(PluginCall call) {
        main.post(() -> {
            JSONArray incoming = call.getArray("ids");
            List<String> ids = new ArrayList<>();
            if (incoming != null) for (int i = 0; i < incoming.length(); i++) ids.add(incoming.optString(i));
            JSONArray remaining = WatchEventQueue.ack(readQueue(), ids);
            if (disk.edit().putString(QUEUE, remaining.toString()).commit()) call.resolve();
            else call.reject("Could not save Vela event acknowledgements");
        });
    }

    @PluginMethod public void sendSnapshot(PluginCall call) {
        String json = call.getString("json");
        main.post(() -> {
            boolean accepted = listeningNode != null && json != null && json.length() <= MAX_SNAPSHOT;
            if (accepted) {
                waiting = json;
                sendWaiting();
            }
            call.resolve(new JSObject().put("sent", accepted));
        });
    }

    private void sendWaiting() {
        if (listeningNode == null || sending != 0 || waiting == null) return;
        String json = waiting;
        waiting = null;
        nextStamp = WatchEventQueue.nextStamp(nextStamp, System.currentTimeMillis());
        if (!disk.edit().putLong("snapshotStamp", nextStamp).commit()) return;
        List<String> parts = new ArrayList<>();
        for (int from = 0; from < json.length();) {
            int to = Math.min(from + CHUNK_SIZE, json.length());
            if (to < json.length() && Character.isHighSurrogate(json.charAt(to - 1))) to--;
            parts.add(json.substring(from, to));
            from = to;
        }
        sending = nextStamp;
        sendPart(parts, 0, sending, listeningNode);
    }

    private void sendPart(List<String> parts, int index, long stamp, String node) {
        if (sending != stamp) return;
        if (index == parts.size()) { sent(stamp); return; }
        JSObject payload = new JSObject().put("v", 1).put("kind", "snapshot")
            .put("stamp", stamp).put("i", index).put("n", parts.size()).put("part", parts.get(index));
        messages.sendMessage(node, payload.toString().getBytes(StandardCharsets.UTF_8))
            .addOnSuccessListener(ignored -> main.post(() -> sendPart(parts, index + 1, stamp, node)))
            .addOnFailureListener(error -> main.post(() -> sent(stamp)));
    }

    private void sent(long stamp) {
        if (sending != stamp) return;
        sending = 0;
        sendWaiting();
    }
}
