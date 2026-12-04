/**
 * A synthesised ring, so there is no audio file to ship or fail to load.
 *
 * Browsers block AudioContext until the page has been interacted with. By the
 * time a call arrives the agent has signed in, which counts — but the whole
 * thing is wrapped in try/catch anyway, because a silent ring is a nuisance
 * and a thrown error would take the call banner down with it.
 */
let audioCtx = null;
let timer = null;

function beep() {
  const o = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  o.type = 'sine';
  o.frequency.value = 480;
  g.gain.setValueAtTime(0.0001, audioCtx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.18, audioCtx.currentTime + 0.05);
  g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + 0.7);
  o.connect(g).connect(audioCtx.destination);
  o.start();
  o.stop(audioCtx.currentTime + 0.75);
}

export function startRing() {
  stopRing();
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    beep();
    timer = setInterval(() => {
      try {
        beep();
      } catch {
        stopRing();
      }
    }, 2000);
  } catch {
    /* audio is a nicety; ignore if blocked */
  }
}

export function stopRing() {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}
