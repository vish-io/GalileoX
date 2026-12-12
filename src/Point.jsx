import React, { useState, useRef } from 'react'
import { Monitor, ImagePlus, Check, Type } from 'lucide-react'
import { call, native } from './bridge'
export function Point({ attach, setText }) {
  const [screens, list] = useState([]),
    [src, set] = useState(''),
    [rect, box] = useState(null),
    [error, err] = useState(''),
    [textMode, setTextMode] = useState(false),
    [pasted, setPasted] = useState('')
  const image = useRef(),
    start = useRef(),
    input = useRef()
  async function capture() {
    err('')
    let stream
    try {
      if (native) {
        const choices = await call('screens')
        if (!choices.length) throw Error()
        list(choices)
        return
      }
      stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false })
      const video = document.createElement('video')
      video.srcObject = stream
      await video.play()
      const canvas = document.createElement('canvas')
      canvas.width = video.videoWidth
      canvas.height = video.videoHeight
      canvas.getContext('2d').drawImage(video, 0, 0)
      set(canvas.toDataURL())
    } catch {
      err('Screen unavailable. Check sharing permissions or choose an image.')
    } finally {
      stream?.getTracks().forEach((t) => t.stop())
    }
  }
  function point(e) {
    const r = image.current.getBoundingClientRect(),
      clamp = (n) => Math.max(0, Math.min(n, 1))
    return [clamp((e.clientX - r.left) / r.width), clamp((e.clientY - r.top) / r.height)]
  }
  function crop() {
    const img = image.current,
      [x, y, w, h] = rect || [0, 0, 1, 1],
      width = img.naturalWidth * w,
      height = img.naturalHeight * h,
      scale = Math.min(1, 1024 / Math.max(width, height))
    if (width < 4 || height < 4) {
      err('Select a larger area.')
      return
    }
    const canvas = document.createElement('canvas')
    canvas.width = width * scale
    canvas.height = height * scale
    canvas
      .getContext('2d')
      .drawImage(
        img,
        x * img.naturalWidth,
        y * img.naturalHeight,
        width,
        height,
        0,
        0,
        canvas.width,
        canvas.height,
      )
    attach(canvas.toDataURL('image/jpeg', 0.9))
  }
  return (
    <>
      <p>
        Point at a screen to ask about it. Prefer pasting text if available — it is faster and more
        private than a screenshot.
      </p>
      {!src && !textMode ? (
        <>
          <div className="row">
            <button className="primary" onClick={capture}>
              <Monitor />
              Choose screen
            </button>
            <button className="sub" onClick={() => input.current.click()}>
              <ImagePlus />
              Upload image
            </button>
            <button className="sub" onClick={() => setTextMode(true)}>
              <Type />
              Paste text instead
            </button>
          </div>
          <input
            hidden
            type="file"
            accept="image/png,image/jpeg,image/webp"
            ref={input}
            onChange={(e) => {
              const file = e.target.files[0]
              if (file && /^image\/(png|jpeg|webp)$/.test(file.type) && file.size <= 20e6) {
                const reader = new FileReader()
                reader.onload = () => set(reader.result)
                reader.readAsDataURL(file)
              } else err('Choose a PNG, JPEG or WebP up to 20 MB.')
            }}
          />
          {screens.map((s) => (
            <button
              key={s.name}
              onClick={() => {
                set(s.src)
                list([])
              }}
            >
              <img width="140" src={s.src} alt="" />
              {s.name}
            </button>
          ))}
        </>
      ) : (
        <>
          <small>Drag to crop. Exclude passwords and private details.</small>
          <div className="crop">
            <img
              draggable={false}
              src={src}
              ref={image}
              alt="Select an area"
              onError={() => {
                set('')
                err('Invalid image.')
              }}
              onPointerDown={(e) => {
                e.target.setPointerCapture(e.pointerId)
                start.current = point(e)
                box(null)
              }}
              onPointerMove={(e) => {
                if (!start.current) return
                const [a, b] = start.current,
                  [x, y] = point(e)
                box([Math.min(x, a), Math.min(y, b), Math.abs(x - a), Math.abs(y - b)])
              }}
              onPointerUp={() => (start.current = null)}
            />
            {rect && (
              <div
                style={{
                  left: rect[0] * 100 + '%',
                  top: rect[1] * 100 + '%',
                  width: rect[2] * 100 + '%',
                  height: rect[3] * 100 + '%',
                }}
              />
            )}
          </div>
          <div className="row">
            <button className="sub" onClick={() => box(null)}>
              Reset crop
            </button>
            <button className="primary" onClick={crop}>
              <Check />
              {rect ? 'Use selection' : 'Use whole image'}
            </button>
          </div>
        </>
      )}
      {textMode && (
        <>
          <small>
            Paste the text you see on screen. Exclude passwords and private details. This is sent as text,
            not an image.
          </small>
          <textarea
            autoFocus
            rows={6}
            placeholder="Paste visible text here…"
            value={pasted}
            onChange={(e) => setPasted(e.target.value)}
          />
          <div className="row">
            <button className="sub" onClick={() => setTextMode(false)}>
              Back to screenshot
            </button>
            <button
              className="primary"
              disabled={!pasted.trim()}
              onClick={() => {
                setText(pasted.trim())
              }}
            >
              <Check />
              Use this text
            </button>
          </div>
        </>
      )}
      {error && <small className="error">{error}</small>}
    </>
  )
}
