import { useLayoutEffect, useRef } from 'react'

export default function PageHeader({ title, subtitle, actions, decoration, className = '', children }) {
  const toolbarRef = useRef(null)
  const titleRef = useRef(null)

  useLayoutEffect(() => {
    const toolbar = toolbarRef.current
    const titleBlock = titleRef.current
    let frame = 0
    let previousProgress = -1
    const update = () => {
      frame = 0
      const { top, height } = titleBlock.getBoundingClientRect()
      const covered = toolbar.getBoundingClientRect().bottom - top
      const progress = Math.max(0, Math.min(1, covered / Math.max(32, height)))
      if (progress === previousProgress) return
      previousProgress = progress
      toolbar.style.setProperty('--title-progress', progress)
      titleBlock.style.setProperty('--title-progress', progress)
    }
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(update)
    }
    update()
    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : null
    observer?.observe(toolbar)
    observer?.observe(titleBlock)
    return () => {
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
      observer?.disconnect()
      if (frame) window.cancelAnimationFrame(frame)
    }
  }, [])

  return <>
    <div className="hdr primary-toolbar" ref={toolbarRef}>
      <div className="primary-toolbar-copy" aria-hidden="true">
        <div className="primary-toolbar-title">{title}</div>
        {subtitle && <div className="primary-toolbar-subtitle">{subtitle}</div>}
      </div>
      {actions && <div className="hdr-actions">{actions}</div>}
    </div>
    <header className={`hdr primary-title${className ? ` ${className}` : ''}`}>
      {decoration}
      <div className="primary-title-copy" ref={titleRef}>
        <h1>{title}</h1>
        {subtitle && <div className="sub">{subtitle}</div>}
      </div>
      {children}
    </header>
  </>
}
