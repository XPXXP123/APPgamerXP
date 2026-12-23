import { useEffect, useLayoutEffect, useRef } from 'react'
import { AxeShape, ShieldShape, SwordShape, TaglineShape, WordmarkShape } from './GamerXpMark'
import { AXE_POSE, MARK_VIEW, MARK_VIEWBOX, SWORD_POSE } from './logoPaths'
import './brand-intro.css'

/* Roteiro, em ms. */
const HIT_1 = 430
const HIT_2 = 990
const SHIELD_SHUT = 1190
const NAME_SET = 1370
/** Fim da luta: a logo voa do centro até o lugar dela no cabeçalho, e a tela aparece por baixo. */
const FLY_AT = 1480
const TOTAL = 2120
const REDUCED_HOLD = 300

const EASE_IN = 'cubic-bezier(0.55, 0, 0.9, 0.45)'
const EASE_OUT = 'cubic-bezier(0.12, 0.75, 0.3, 1)'
const EASE_FLY = 'cubic-bezier(0.62, 0, 0.16, 1)'
const EASE_IN_OUT = 'cubic-bezier(0.45, 0, 0.55, 1)'

type Pose = { at: number; x: number; y: number; turn: number; size: number; ease?: string }
type Weapon = { x: number; y: number; angle: number }

/**
 * Pose em que o ponto `grip` do eixo da arma (em unidades da logo) fica no ponto (px, py) do palco.
 * O resultado é relativo à pose final: x = y = turn = 0 e size = 1 é exatamente a arma da logo.
 */
function aim(
  weapon: Weapon,
  at: number,
  size: number,
  turn: number,
  grip: number,
  px: number,
  py: number,
  ease?: string
): Pose {
  const rad = ((weapon.angle + turn) * Math.PI) / 180
  return { at, turn, size, x: px + Math.sin(rad) * grip * size - weapon.x, y: py - Math.cos(rad) * grip * size - weapon.y, ease }
}

/** Ponto do primeiro choque: o centro da tela. */
const CLASH = { x: 140.5, y: 136 }

/* As armas lutam perto da câmera (maiores) e recuam para o tamanho da logo no golpe final. */
function swordPoses(edge: number, k: number): Pose[] {
  return [
    // Entra pela esquerda já armada para trás, segura um instante e dispara.
    aim(SWORD_POSE, 0, 2.3 * k, -176, 0, -edge - 90, 176),
    aim(SWORD_POSE, 130, 2.3 * k, -192, 0, -edge * 0.5, 168, EASE_OUT),
    aim(SWORD_POSE, HIT_1, 2 * k, -84, 24, CLASH.x, CLASH.y, EASE_IN),
    // Trava curta do impacto, depois ricocheteia.
    aim(SWORD_POSE, HIT_1 + 45, 2 * k, -81, 24, CLASH.x + 2, CLASH.y + 1),
    aim(SWORD_POSE, 690, 2 * k, -150, 0, 42, 146, EASE_OUT),
    aim(SWORD_POSE, 790, 2.1 * k, -164, 0, 30, 132, EASE_IN_OUT),
    // Segundo golpe: desce girando e crava na pose da logo.
    { at: HIT_2, x: 0, y: 0, turn: 0, size: 1, ease: EASE_IN }
  ]
}

function axePoses(edge: number, k: number): Pose[] {
  return [
    aim(AXE_POSE, 0, 2.3 * k, 34, 0, 281 + edge + 90, 172),
    aim(AXE_POSE, 130, 2.3 * k, 48, 0, 281 + edge * 0.5, 162, EASE_OUT),
    aim(AXE_POSE, HIT_1, 2 * k, -88, -24, CLASH.x, CLASH.y, EASE_IN),
    aim(AXE_POSE, HIT_1 + 45, 2 * k, -91, -24, CLASH.x - 2, CLASH.y + 1),
    aim(AXE_POSE, 690, 2 * k, 30, 0, 238, 146, EASE_OUT),
    aim(AXE_POSE, 790, 2.1 * k, 46, 0, 250, 132, EASE_IN_OUT),
    { at: HIT_2, x: 0, y: 0, turn: 0, size: 1, ease: EASE_IN }
  ]
}

/** Converte as poses em keyframes. O easing de um keyframe vale para o trecho que sai dele. */
function weaponFrames(poses: Pose[], unit: number): Keyframe[] {
  const frames: Keyframe[] = poses.map((p, i) => ({
    offset: p.at / TOTAL,
    transform: `translate(${p.x * unit}px, ${p.y * unit}px) rotate(${p.turn}deg) scale(${p.size})`,
    easing: poses[i + 1]?.ease ?? 'linear'
  }))
  frames.push({ offset: 1, transform: 'translate(0px, 0px) rotate(0deg) scale(1)' })
  return frames
}

/** Tremor curto, que morre sozinho. */
function shake(at: number, force: number): Keyframe[] {
  const steps = [0, 1, -0.7, 0.42, -0.2, 0]
  return steps.map((s, i) => ({
    offset: (at + i * 26) / TOTAL,
    transform: `translate(${s * force * 0.45}px, ${s * force}px)`
  }))
}

type Spark = { t0: number; x: number; y: number; vx: number; vy: number; life: number; size: number; color: string }
const SPARK_COLORS = ['#ffffff', '#cff6fe', '#6adef5', '#29d0e6']

function makeSparks(): Spark[] {
  const burst = (t0: number, x: number, y: number, count: number, speed: number): Spark[] =>
    Array.from({ length: count }, (_, i) => {
      // Mais faíscas para os lados e para cima, como metal raspando.
      const angle = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.5
      const v = speed * (0.35 + Math.random() ** 1.6)
      return {
        t0: t0 + Math.random() * 18,
        x,
        y,
        vx: Math.cos(angle) * v * 1.25,
        vy: Math.sin(angle) * v - speed * 0.22,
        life: 190 + Math.random() * 230,
        size: 0.55 + Math.random() * 0.95,
        color: SPARK_COLORS[i % SPARK_COLORS.length]
      }
    })
  return [...burst(HIT_1, CLASH.x, CLASH.y, 30, 0.3), ...burst(HIT_2, SWORD_POSE.x, SWORD_POSE.y - 1, 44, 0.42)]
}

const SPARKS_VIEW = { x: MARK_VIEW.x - MARK_VIEW.w * 0.3, y: MARK_VIEW.y - MARK_VIEW.h * 0.3, w: MARK_VIEW.w * 1.6 }

/** A posição depende só do tempo, então um quadro perdido não muda a trajetória. */
function drawSparks(ctx: CanvasRenderingContext2D, sparks: Spark[], now: number): void {
  const { width, height } = ctx.canvas
  const k = width / SPARKS_VIEW.w
  ctx.clearRect(0, 0, width, height)
  ctx.lineCap = 'round'
  const place = (s: Spark, t: number): [number, number] => {
    const travel = 170 * (1 - Math.exp(-t / 170))
    return [(s.x + s.vx * travel - SPARKS_VIEW.x) * k, (s.y + s.vy * travel + 0.00016 * t * t - SPARKS_VIEW.y) * k]
  }
  for (const s of sparks) {
    const t = now - s.t0
    if (t < 0 || t > s.life) continue
    const left = 1 - t / s.life
    ctx.globalAlpha = Math.min(1, left * 1.6)
    ctx.strokeStyle = s.color
    ctx.lineWidth = s.size * k * (0.4 + left * 0.6)
    ctx.beginPath()
    ctx.moveTo(...place(s, Math.max(0, t - 26)))
    ctx.lineTo(...place(s, t))
    ctx.stroke()
  }
  ctx.globalAlpha = 1
}

const pct = (v: number, from: number, size: number): string => `${((v - from) / size) * 100}%`
const originOf = (w: Weapon): string => `${pct(w.x, MARK_VIEW.x, MARK_VIEW.w)} ${pct(w.y, MARK_VIEW.y, MARK_VIEW.h)}`
const at = (ms: number): number => ms / TOTAL

/** Partes da tela que entram durante o voo da logo, na ordem do atributo data-intro-reveal. */
const REVEAL: Record<string, { at: number; from: string }> = {
  nav: { at: FLY_AT + 400, from: 'translateY(14px)' },
  header: { at: FLY_AT + 110, from: 'translateY(-10px)' },
  main: { at: FLY_AT + 200, from: 'translateY(18px)' }
}

/** Abertura do app: espada e machado se chocam, viram a logo e ela pousa no cabeçalho. */
export function BrandIntro({ onDone }: { onDone: () => void }) {
  const rootRef = useRef<HTMLDivElement>(null)
  const flightRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const onDoneRef = useRef(onDone)
  const finishedRef = useRef(false)

  useEffect(() => {
    onDoneRef.current = onDone
  }, [onDone])

  // Layout effect: os [data-intro-reveal] já nascem escondidos, antes da primeira pintura.
  useLayoutEffect(() => {
    const root = rootRef.current
    const flight = flightRef.current
    const stage = stageRef.current
    const canvas = canvasRef.current
    if (!root || !flight || !stage || !canvas || finishedRef.current) return

    const finish = (): void => {
      if (finishedRef.current) return
      finishedRef.current = true
      onDoneRef.current()
    }
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const animations: Animation[] = []
    let raf = 0
    // A animação avisa quando termina; o timer é só a garantia de que a tela sempre abre.
    let timer = window.setTimeout(finish, reduced ? REDUCED_HOLD : TOTAL + 400)

    /** Pular corta a luta e vai direto ao voo da logo; pular de novo abre a tela na hora. */
    const skip = (): void => {
      const now = Number(animations[0]?.currentTime ?? TOTAL)
      if (now >= FLY_AT) {
        finish()
        return
      }
      animations.forEach((animation) => {
        animation.currentTime = FLY_AT
      })
      window.clearTimeout(timer)
      timer = window.setTimeout(finish, TOTAL - FLY_AT + 400)
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' && e.key !== 'Enter' && e.key !== ' ') return
      // A tecla só pula a abertura; não pode acionar um botão que ainda está coberto.
      e.preventDefault()
      e.stopPropagation()
      skip()
    }
    window.addEventListener('keydown', onKey, true)
    // O destino do voo é medido uma vez; se a tela girar, abre direto. Só a altura mudando
    // (barra de status ou teclado do Android) não interrompe a abertura.
    const startWidth = window.innerWidth
    const onResize = (): void => {
      if (window.innerWidth !== startWidth) finish()
    }
    window.addEventListener('resize', onResize)
    // Com o app em segundo plano as animações param: abre sem esperar por elas.
    let hiddenTimer = 0
    const onVisibility = (): void => {
      window.clearTimeout(hiddenTimer)
      if (document.hidden) hiddenTimer = window.setTimeout(finish, 0)
    }
    document.addEventListener('visibilitychange', onVisibility)
    onVisibility()
    root.addEventListener('click', skip)

    if (!reduced) {
      const unit = stage.clientWidth / MARK_VIEW.w
      const edge = Math.max(0, (root.clientWidth / unit - MARK_VIEW.w) / 2)
      const animate = (el: Element, frames: Keyframe[], delay = 0): Animation => {
        const animation = el.animate(frames, { duration: TOTAL, delay, fill: 'both' })
        animations.push(animation)
        return animation
      }
      const play = (part: string, frames: Keyframe[], delay = 0): Animation[] =>
        Array.from(root.querySelectorAll<HTMLElement>(`[data-part="${part}"]`), (el) => animate(el, frames, delay))

      // Em retrato as armas lutam um pouco menores para o choque caber na largura.
      const fight = root.clientWidth < 600 ? 0.82 : 1
      const sword = weaponFrames(swordPoses(edge, fight), unit)
      const axe = weaponFrames(axePoses(edge, fight), unit)
      const [clock] = play('sword', sword)
      if (clock) clock.onfinish = finish
      play('axe', axe)
      // Rastro: a mesma arma, um pouco atrasada e quase transparente.
      play('sword-trail', sword, 24)
      play('axe-trail', axe, 24)

      play('stage', [
        { offset: 0, transform: 'translate(0px, 0px)' },
        ...shake(HIT_1, unit * 1.3),
        ...shake(HIT_2, unit * 2.2),
        { offset: 1, transform: 'translate(0px, 0px)' }
      ])
      play('flash', [
        { offset: 0, opacity: 0, transform: 'translate(-50%, -50%) scale(0.35)' },
        { offset: at(HIT_1 - 12), opacity: 0, transform: 'translate(-50%, -50%) scale(0.35)' },
        { offset: at(HIT_1 + 22), opacity: 0.85, transform: 'translate(-50%, -50%) scale(0.8)', easing: 'ease-out' },
        { offset: at(HIT_1 + 210), opacity: 0, transform: 'translate(-50%, -50%) scale(1.15)' },
        { offset: 1, opacity: 0, transform: 'translate(-50%, -50%) scale(1.15)' }
      ])
      play('ring', [
        { offset: 0, opacity: 0, transform: 'translate(-50%, -50%) scale(0.1)' },
        { offset: at(HIT_2 - 1), opacity: 0, transform: 'translate(-50%, -50%) scale(0.1)' },
        { offset: at(HIT_2), opacity: 0.8, transform: 'translate(-50%, -50%) scale(0.1)', easing: EASE_OUT },
        { offset: at(HIT_2 + 260), opacity: 0, transform: 'translate(-50%, -50%) scale(1.5)' },
        { offset: 1, opacity: 0, transform: 'translate(-50%, -50%) scale(1.5)' }
      ])

      const half = (side: number): Keyframe[] => [
        { offset: 0, opacity: 0, transform: `translateX(${side * 34}%)` },
        { offset: at(HIT_2 + 30), opacity: 0, transform: `translateX(${side * 34}%)`, easing: EASE_IN },
        { offset: at(HIT_2 + 100), opacity: 1, transform: `translateX(${side * 24}%)`, easing: EASE_IN },
        { offset: at(SHIELD_SHUT), opacity: 1, transform: 'translateX(0%)' },
        { offset: 1, opacity: 1, transform: 'translateX(0%)' }
      ]
      play('half-left', half(-1))
      play('half-right', half(1))
      play('tagline', [
        { offset: 0, opacity: 0 },
        { offset: at(SHIELD_SHUT), opacity: 0 },
        { offset: at(SHIELD_SHUT + 110), opacity: 1 },
        { offset: 1, opacity: 1 }
      ])
      play('name', [
        { offset: 0, opacity: 0, transform: 'scale(1.12)' },
        { offset: at(SHIELD_SHUT + 10), opacity: 0, transform: 'scale(1.12)', easing: EASE_IN },
        { offset: at(NAME_SET - 40), opacity: 1, transform: 'scale(0.985)', easing: 'ease-out' },
        { offset: at(NAME_SET), opacity: 1, transform: 'scale(1)' },
        { offset: 1, opacity: 1, transform: 'scale(1)' }
      ])

      // Voo: do centro da tela até o retângulo exato da logo do cabeçalho.
      const target = Array.from(document.querySelectorAll<HTMLElement>('[data-brand-anchor]'))
        .find((el) => el.offsetWidth > 0)
      const anchor = target?.getBoundingClientRect()
      const from = flight.getBoundingClientRect()
      if (anchor && from.width > 0) {
        const landing = `translate(${anchor.left - from.left}px, ${anchor.top - from.top}px) scale(${anchor.width / from.width})`
        play('flight', [
          { offset: 0, transform: 'translate(0px, 0px) scale(1)' },
          { offset: at(FLY_AT), transform: 'translate(0px, 0px) scale(1)', easing: EASE_FLY },
          { offset: 1, transform: landing }
        ])
        // A logo parada só aparece quando a que voa pousa, para não ficarem duas na tela.
        animate(target!, [
          { offset: 0, opacity: 0 },
          { offset: 0.99, opacity: 0 },
          { offset: 1, opacity: 1 }
        ])
      } else {
        // Sem âncora na tela, a logo se apaga junto com o fundo.
        play('flight', [
          { offset: 0, opacity: 1 },
          { offset: at(FLY_AT), opacity: 1 },
          { offset: 1, opacity: 0 }
        ])
      }
      play('backdrop', [
        { offset: 0, opacity: 1 },
        { offset: at(FLY_AT + 60), opacity: 1, easing: EASE_IN_OUT },
        { offset: at(FLY_AT + 480), opacity: 0 },
        { offset: 1, opacity: 0 }
      ])
      document.querySelectorAll<HTMLElement>('[data-intro-reveal]').forEach((el) => {
        const reveal = REVEAL[el.dataset.introReveal ?? '']
        if (!reveal) return
        animate(el, [
          { offset: 0, opacity: 0, transform: reveal.from },
          { offset: at(reveal.at), opacity: 0, transform: reveal.from, easing: EASE_OUT },
          { offset: 1, opacity: 1, transform: 'translateY(0px)' }
        ])
      })

      const ctx = canvas.getContext('2d')
      if (ctx && clock) {
        const density = Math.min(window.devicePixelRatio || 1, 1.5)
        canvas.width = Math.round(canvas.clientWidth * density)
        canvas.height = Math.round(canvas.clientHeight * density)
        const sparks = makeSparks()
        const loop = (): void => {
          drawSparks(ctx, sparks, Number(clock.currentTime ?? 0))
          raf = requestAnimationFrame(loop)
        }
        raf = requestAnimationFrame(loop)
      }
    }

    return () => {
      window.clearTimeout(timer)
      cancelAnimationFrame(raf)
      window.removeEventListener('keydown', onKey, true)
      window.clearTimeout(hiddenTimer)
      window.removeEventListener('resize', onResize)
      document.removeEventListener('visibilitychange', onVisibility)
      root.removeEventListener('click', skip)
      animations.forEach((animation) => animation.cancel())
    }
  }, [])

  const swordOrigin = { transformOrigin: originOf(SWORD_POSE) }
  const axeOrigin = { transformOrigin: originOf(AXE_POSE) }

  return (
    <div ref={rootRef} className="gx-intro" data-part="root" aria-hidden="true">
      <div className="gx-intro-backdrop" data-part="backdrop" />
      <div ref={flightRef} className="gx-intro-flight" data-part="flight">
        <div ref={stageRef} className="gx-intro-stage" data-part="stage">
          <div className="gx-intro-layer" data-part="half-left">
            <svg viewBox={MARK_VIEWBOX} className="gx-intro-half-left">
              <ShieldShape />
            </svg>
          </div>
          <div className="gx-intro-layer" data-part="half-right">
            <svg viewBox={MARK_VIEWBOX} className="gx-intro-half-right">
              <ShieldShape />
            </svg>
          </div>
          <div className="gx-intro-layer" data-part="tagline">
            <svg viewBox={MARK_VIEWBOX}>
              <TaglineShape />
            </svg>
          </div>
          <div className="gx-intro-layer" data-part="name" style={{ transformOrigin: '50% 42%' }}>
            <svg viewBox={MARK_VIEWBOX}>
              <WordmarkShape />
            </svg>
          </div>
          <div
            className="gx-intro-ring"
            data-part="ring"
            style={{ left: pct(SWORD_POSE.x, MARK_VIEW.x, MARK_VIEW.w), top: pct(SWORD_POSE.y, MARK_VIEW.y, MARK_VIEW.h) }}
          />
          <div className="gx-intro-layer" data-part="sword-trail" style={{ ...swordOrigin, opacity: 0.22 }}>
            <svg viewBox={MARK_VIEWBOX}>
              <SwordShape />
            </svg>
          </div>
          <div className="gx-intro-layer" data-part="axe-trail" style={{ ...axeOrigin, opacity: 0.22 }}>
            <svg viewBox={MARK_VIEWBOX}>
              <AxeShape />
            </svg>
          </div>
          <div className="gx-intro-layer" data-part="sword" style={swordOrigin}>
            <svg viewBox={MARK_VIEWBOX}>
              <SwordShape />
            </svg>
          </div>
          <div className="gx-intro-layer" data-part="axe" style={axeOrigin}>
            <svg viewBox={MARK_VIEWBOX}>
              <AxeShape />
            </svg>
          </div>
          <div
            className="gx-intro-flash"
            data-part="flash"
            style={{ left: pct(CLASH.x, MARK_VIEW.x, MARK_VIEW.w), top: pct(CLASH.y, MARK_VIEW.y, MARK_VIEW.h) }}
          />
          <canvas ref={canvasRef} className="gx-intro-sparks" />
        </div>
      </div>
    </div>
  )
}
