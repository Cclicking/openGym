# 小米手环 10

Android OpenGym 和手环快应用的测试包名都是 `com.click.opengym`。正常的 OpenGym Android 构建沿用原来的包名。这个版本使用小米运动健康提供的设备通信，训练同步可以在本地完成。

手环端源码和构建说明位于独立的 [opengym-vela 仓库](https://github.com/Cclicking/opengym-vela)。

## 构建测试包

1. 从[小米设备通信文档](https://iot.mi.com/vela/quickapp/zh/features/network/interconnect.html#开发注意事项)下载官方 `interconnect` 示例，将其中 `libs/xms-wearable-lib_1.4_release.aar` 放到 `frontend/android/app/`。该文件由本机提供。
2. 在仓库的 `frontend` 目录生成 Android 的 Web 资源，再构建 APK。以下命令适用于 PowerShell，`ANDROID_HOME` 指向本机 Android SDK。

   ```powershell
   npm.cmd ci
   $env:VITE_MOBILE = '1'
   npm.cmd exec -- vite build
   node ../scripts/catalogue/stage-media.mjs dist
   npm.cmd exec -- cap sync android
   Set-Location android
   .\gradlew.bat -Pvela :app:assembleSideloadDebug
   ```

   APK 位于 `frontend/android/app/build/outputs/apk/sideload/debug/app-sideload-debug.apk`。`-Pvela` 启用小米 SDK 和 `com.click.opengym` 测试包名，也停用上游 APK 的自动更新。

3. 用 APK 的 Android 调试密钥在手环仓库的 `sign/debug/` 生成 `private.pem` 和 `certificate.pem`，具体转换方式见上述小米文档。APK 与 RPK 必须使用同一证书。密钥文件由本机保管。
4. 在手环仓库运行 `npm ci` 和 `npm run build`，或用 AIoT-IDE 打开该仓库打包。RPK 位于该仓库的 `dist/`，文件名包含手环端版本号。

## 联调与验收

1. 用小米运动健康把手环配对到 Android 手机，在支持安装第三方 RPK 的环境中装入对应的 RPK，并在手机安装同签名 APK。
2. 打开手机 OpenGym，如果小米运动健康提示授权，请允许设备管理。开始一场含至少三组的训练，再打开腕上 openGym，检查动作、重量、次数和进度。
3. 在手环完成第一组，检查手机也记录了这一组。测试手环上的 `+15 秒`、跳过与倒计时结束振动。
4. 断开蓝牙后完成第二组。退出再打开手环应用，确认这一组仍显示待同步。重连并打开手机 OpenGym，检查这一组只计一次。也可以先在手机保存，再重连检查第二组是否补入原训练。

首版在腕上按手机显示的目标值记录训练。开始、结束、改重量和次数以及有氧或距离项目在手机操作。手环检测到休息结束时振动。默认允许熄屏，休息期间可手动开启常亮。切回表盘或重新打开应用时按绝对结束时间恢复倒计时。熄屏、退到表盘和后台的准点振动受固件调度影响，应分别用真机验收。连接断开时，手环在本地存储待同步事件，直到手机应用确认收到并应用。手机进程结束后，重新打开 OpenGym 会继续同步。

手环 10 模拟器可检查界面和本地逻辑。普通模拟器会话没有与手机配对，连接和物理振动以目标设备的实测为准。真机安装方式见[小米调试常见问题](https://iot.mi.com/vela/quickapp/zh/guide/other/faq.html)。
