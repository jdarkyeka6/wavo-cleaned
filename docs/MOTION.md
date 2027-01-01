# How Wavo moves

Based on Apple's WWDC 2018 talk *Designing Fluid Interfaces*. Apple gives the
ideas; the numbers here are ours and live in one place, `src/motion/spring.js`.

The person is in charge, never the animation. Nothing on screen may make
someone wait until it has finished moving.

## The rules

1. **Answer on touch-down, act on touch-up.** `press.js` does this for every
   button, link and `<summary>`. Sliding off lets go, coming back presses again.
   Put `data-press="flat"` on something that should glow but not shrink.
2. **Springs, not durations.** Never write `transition: transform` or a
   `@keyframes` that moves something. A CSS duration cannot be grabbed or
   redirected. Colours may fade with CSS. Endless spinners are fine.
3. **Overshoot only after a throw.** What opens because of a tap arrives without
   bouncing (`damping: 1`). What a finger let go of while moving may pass its
   target a little (`thrown`).
4. **Edges resist.** Past a limit, use `rubber` or `soft`, never a hard stop.
5. **Everything can be interrupted.** A new target keeps the current position
   and speed. A finger stops a moving thing where it is.
6. **State first, picture second.** The app's state changes at once, and the old
   screen leaves on its own (`Presence`). Never delay state with `setTimeout`
   so that an animation can finish.
7. **Show a tap before it is saved.** Use `useOptimisticData`. If saving fails,
   the change goes back and a notice says so.
8. **Less motion means less motion.** With Reduce Motion on, things fade instead
   of travelling. Following a finger stays, because that is the person moving it.

## What to use

Import from `src/motion`.

| For | Use |
| --- | --- |
| Something that opens in front | `<Presence>{open && <Surface panel=".my-sheet" onDismiss={close}>…</Surface>}</Presence>` |
| A screen on top of its list | `<DeepPage onBack={…}>` |
| Tab bar highlight, tab change | `TabPill`, `useTabMotion` |
| Switch | `ToggleRow`, or `Knob` inside your own button |
| A bar that shows a value | `FluidBar` |
| An icon that turns | `Spin` |
| Something new in a list | `arrive(element, { y: 12 })` |
| Jumping to something | `revealFluid(element)` |
| Pull to refresh | `PullToRefresh` |

`Surface` chooses between sheet and dialog by looking at where the panel sits.
Set `kind` for the others: `side`, `pop`, `toast`, `cover`. With `onDismiss` it
can be flicked away; leave it out while something is being saved.

With a portal, put `Presence` **inside** `createPortal(…)`, not around it.

For something new, use a `Value` from `engine.js` and `onDrag` from
`gesture.js`. Change only `translate`, `scale`, `rotate` and `opacity`: those do
not make the page lay itself out again.
Give large parts `will-change: LAYER` while they move and take it away at rest;
without it the phone redraws the whole part every frame.

## Checking it

`node --test tests/motion-*.test.mjs tests/optimistic.test.mjs` covers the
physics, fast repeated input, turning around and catching mid-movement.

By hand, on a real iPhone:

- Open and close a sheet as fast as you can. It must never jump.
- Swipe back from a chat, then change your mind halfway.
- Catch a sheet while it is still moving.
- Tap a tab while the previous change is still going on.
- Turn on Settings → Accessibility → Motion → Reduce Motion and repeat.
