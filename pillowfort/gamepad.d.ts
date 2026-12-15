// Fallback touch gamepad for phones (prefer context-based, game-specific touch
// interactions first; use this unified overlay when a game needs real-time
// multi-button, D-pad/stick, or 3D camera controls).
// 1. Load in index.html with a script tag (crossorigin="anonymous") before the
//    game's scripts, from
//    https://www.gstatic.com/pillowfort/touch-gamepad/v1.js
// 2. Complete API below (shown only on touch devices; when opting in, don't
//    duplicate its stick or buttons with custom overlays). Call
//    window.pillowfort?.gamepad?.setControls(...).

declare namespace pillowfort.gamepad {
  // Shows/updates controls on touch devices (safe to call per scene/frame).
  // Pass null to hide (menus, cutscenes, game over).
  function setControls(controls: Controls | null): void;
}

interface Controls {
  dpad?: true | 'arrows' | 'wasd'; // Virtual analog stick; Arrow keys (default) or WASD
  // Set buttons fill slots in a, b, y, x order: 1-2 buttons center on the
  // thumb rest spot (72px primary, 64px secondary); 3-4 buttons anchor the
  // 72px primary bottom-right with 56px secondaries fanned around it.
  a?: Button; // default key: 'Space'
  b?: Button; // default key: 'Shift'
  y?: Button; // default key: 'Y'
  x?: Button; // default key: 'X'
  look?: (dx: number, dy: number) => void; // drag delta in px (movementX/Y)
  zoom?: true; // two-finger pinch sends mouse wheel events (deltaY ±100)
}

// label: short contextual action verb or 1 emoji, max 8 chars (prefer e.g.
//        'Jump', 'Dash', 'Use', 'Skill', or '⚔️' over raw 'A'/'B' booleans).
// key:   'A'-'Z', '0'-'9', 'Space', 'Enter', 'Shift', 'ArrowUp'/etc.
type Button = true | string | {label: string; key: string};

// Control touches are consumed (never reach page/canvas listeners) and
// fire standard keydown/keyup events on the active element.
//
// Design notes:
// - Prefer contextual verbs or emojis for button labels (e.g. {a: 'Jump', b: 'Dash'}).
// - Only add controls for actions players can't already tap/drag directly.
// - D-pad up/down can double as jump/crouch to save buttons.
// - Keep HUD out of the bottom-left and bottom-right corners.
