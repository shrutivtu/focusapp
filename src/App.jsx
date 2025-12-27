import { useEffect, useRef, useState } from "react";

const LS_KEY = "focusLoop_react_v1";
const DURATION_SECONDS = 10 * 60;

const pad2 = (n) => String(n).padStart(2, "0");

function todayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

const defaultState = {
  focusText: "",
  remaining: DURATION_SECONDS,
  running: false,
  mustWriteInsight: false,
  insights: [], // { ts, focus, text }
  sessionsByDay: {}, // { "YYYY-MM-DD": number }
  audio: { trackId: "none", volume: 0.25, playing: false },
  theme: 'sunset'
};

function loadState() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return structuredClone(defaultState);
    const parsed = JSON.parse(raw);
    return { ...structuredClone(defaultState), ...parsed };
  } catch {
    return structuredClone(defaultState);
  }
}

function saveState(state) {
  localStorage.setItem(LS_KEY, JSON.stringify(state));
}

function beep() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioCtx();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = "sine";
    o.frequency.value = 880;
    g.gain.value = 0.03;
    o.connect(g);
    g.connect(ctx.destination);
    o.start();
    setTimeout(() => {
      o.stop();
      ctx.close();
    }, 200);
  } catch {}
}

/**
 * WebAudio-based focus sounds (no files needed):
 * - white/pink/brown noise (pink/brown shaped via lowpass)
 * - soft tone with gentle tremolo
 */
function useFocusSound() {
  const ctxRef = useRef(null);
  const gainRef = useRef(null);
  const cleanupRef = useRef(null); // { stop(), disconnect() }

  const stop = () => {
    try {
      if (cleanupRef.current) {
        if (typeof cleanupRef.current.stop === "function") cleanupRef.current.stop();
        if (typeof cleanupRef.current.disconnect === "function") cleanupRef.current.disconnect();
        cleanupRef.current = null;
      }
      if (gainRef.current && typeof gainRef.current.disconnect === "function") {
        gainRef.current.disconnect();
        gainRef.current = null;
      }
      if (ctxRef.current) {
        ctxRef.current.close();
        ctxRef.current = null;
      }
    } catch {}
  };

  const setVolume = (v) => {
    if (gainRef.current) gainRef.current.gain.value = v;
  };

  const startNoise = async (type = "brown", volume = 0.25) => {
    stop();

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioCtx();
    ctxRef.current = ctx;

    // Create noise buffer
    const bufferSize = 2 * ctx.sampleRate;
    const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const output = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) output[i] = Math.random() * 2 - 1;

    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer;
    source.loop = true;

    // Shape noise (very simple but works well)
    let filter = null;
    if (type === "pink") {
      filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 1200;
    } else if (type === "brown") {
      filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 350;
    }

    const gain = ctx.createGain();
    gain.gain.value = volume;
    gainRef.current = gain;

    if (filter) {
      source.connect(filter);
      filter.connect(gain);
    } else {
      source.connect(gain);
    }
    gain.connect(ctx.destination);

    await ctx.resume();
    source.start(0);

    cleanupRef.current = {
      stop: () => {
        try {
          source.stop();
        } catch {}
      },
      disconnect: () => {
        try {
          source.disconnect();
        } catch {}
        try {
          filter?.disconnect();
        } catch {}
      },
    };
  };

  const startTone = async (hz = 120, volume = 0.12) => {
    stop();

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioCtx();
    ctxRef.current = ctx;

    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.value = hz;

    const gain = ctx.createGain();
    gain.gain.value = volume;
    gainRef.current = gain;

    // Gentle tremolo so it’s less “sharp”
    const lfo = ctx.createOscillator();
    lfo.type = "sine";
    lfo.frequency.value = 0.25;

    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.03;

    lfo.connect(lfoGain);
    lfoGain.connect(gain.gain);

    osc.connect(gain);
    gain.connect(ctx.destination);

    await ctx.resume();
    lfo.start();
    osc.start();

    cleanupRef.current = {
      stop: () => {
        try {
          osc.stop();
        } catch {}
        try {
          lfo.stop();
        } catch {}
      },
      disconnect: () => {
        try {
          osc.disconnect();
        } catch {}
        try {
          lfo.disconnect();
        } catch {}
        try {
          lfoGain.disconnect();
        } catch {}
      },
    };
  };

  return { startNoise, startTone, stop, setVolume };
}

export default function App() {
  const [state, setState] = useState(() => loadState());
  const [insightDraft, setInsightDraft] = useState("");
  const sound = useFocusSound();

  // Responsive layout state
  const [isWide, setIsWide] = useState(() =>
    window.matchMedia("(min-width: 920px)").matches
  );

  const MUSIC_TRACKS = [
    { id: "coding", name: "Coding Chillstep", src: "/audio/coding-chillstep.mp3" },
    { id: "launch", name: "Product Launch", src: "/audio/product-launch-ad.mp3" },
    { id: "groove", name: "Productivity Groove", src: "/audio/productivity-groove.mp3" },
    { id: "prod", name: "Productivity", src: "/audio/productivity.mp3" },
    { id: "binaural16", name: "Binaural Beats 16Hz", src: "/audio/pure-binaural-beats16hz.mp3" },
  ];
  
  const musicRef = useRef(null);

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 920px)");
    const handler = (e) => setIsWide(e.matches);

    if (mq.addEventListener) mq.addEventListener("change", handler);
    else mq.addListener(handler);

    return () => {
      if (mq.removeEventListener) mq.removeEventListener("change", handler);
      else mq.removeListener(handler);
    };
  }, []);

  // Persist state
  useEffect(() => {
    saveState(state);
  }, [state]);

  // On load: stop running sessions (simple + safe)
  useEffect(() => {
    if (state.running) setState((s) => ({ ...s, running: false }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Timer
  useEffect(() => {
    if (!state.running) return;

    const id = setInterval(() => {
      setState((s) => {
        if (!s.running) return s;

        if (s.remaining > 1) {
          return { ...s, remaining: s.remaining - 1 };
        }

        beep();
        if (navigator.vibrate) navigator.vibrate([120, 80, 120]);

        return {
          ...s,
          running: false,
          remaining: 0,
          mustWriteInsight: true,
        };
      });
    }, 1000);

    return () => clearInterval(id);
  }, [state.running]);

  useEffect(() => {
    const a = musicRef.current;
    if (!a) return;
  
    const track = MUSIC_TRACKS.find((t) => t.id === state.audio.trackId);
  
    // If we're on a noise mode OR "none", stop music
    if (!track) {
      a.pause();
      a.src = "";
      return;
    }
  
    // If track changed, load it
    if (a.getAttribute("data-src") !== track.src) {
      a.setAttribute("data-src", track.src);
      a.src = track.src;
      a.load();
    }
  
    a.volume = state.audio.volume;
  
    if (state.audio.playing) {
      a.play().catch(() => {
        setState((s) => ({ ...s, audio: { ...s.audio, playing: false } }));
      });
    } else {
      a.pause();
    }
  }, [state.audio.trackId, state.audio.playing, state.audio.volume]);
  

  // Derived UI values
  const mm = Math.floor(state.remaining / 60);
  const ss = state.remaining % 60;
  const timeStr = `${pad2(mm)}:${pad2(ss)}`;

  const sessionsToday = state.sessionsByDay[todayKey()] || 0;
  const lockedFocus = state.running || state.mustWriteInsight;
  const recentInsights = state.insights.slice(-3).reverse();

  // Actions
  const start = () => {
    if (state.mustWriteInsight) return;
    if (!state.focusText.trim()) return;
    setState((s) => ({
      ...s,
      running: true,
      remaining: s.remaining > 0 ? s.remaining : DURATION_SECONDS,
    }));
  };

  const stopTimer = () => setState((s) => ({ ...s, running: false }));

  const restart = () => {
    if (state.mustWriteInsight) return;
    setState((s) => ({ ...s, running: false, remaining: DURATION_SECONDS }));
  };

  const saveInsight = () => {
    if (!state.mustWriteInsight) return;
    const text = (insightDraft || "").trim();
    if (text.length < 5) return;

    setState((s) => {
      const key = todayKey();
      const nextCount = (s.sessionsByDay[key] || 0) + 1;

      return {
        ...s,
        insights: [...s.insights, { ts: Date.now(), focus: s.focusText.trim(), text }],
        sessionsByDay: { ...s.sessionsByDay, [key]: nextCount },
        mustWriteInsight: false,
        remaining: DURATION_SECONDS,
      };
    });

    setInsightDraft("");
  };

  const resetAll = () => {
    if (!confirm("Reset everything? This clears your saved focus and insights.")) return;
    sound.stop();
    setInsightDraft("");
    setState(structuredClone(defaultState));
  };

  const exportData = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(state, null, 2));
      alert("Copied JSON to clipboard!");
    } catch {
      alert(
        "Clipboard blocked. Open DevTools > Application > Local Storage and copy key: " + LS_KEY
      );
    }
  };

  const S = getThemeStyles(state.theme || "sunset");

  const toggleSound = async () => {
    const id = state.audio.trackId;
  
    const isMusic = MUSIC_TRACKS.some((t) => t.id === id);
  
    if (state.audio.playing) {
      // stop everything
      sound.stop(); // stops generated noise/tone
      if (musicRef.current) musicRef.current.pause();
      setState((s) => ({ ...s, audio: { ...s.audio, playing: false } }));
      return;
    }
  
    if (id === "none") return;
  
    // Start either music or generated sound
    if (isMusic) {
      setState((s) => ({ ...s, audio: { ...s.audio, playing: true } }));
    } else {
      if (id === "tone") await sound.startTone(120, state.audio.volume);
      else await sound.startNoise(id, state.audio.volume);
  
      setState((s) => ({ ...s, audio: { ...s.audio, playing: true } }));
    }
  };
  

  return (
    <div style={S.page}>
      <div style={S.container}>
      <audio ref={musicRef} loop style={{ display: "none" }} />

        <div style={S.header}>
          <div>
            <div style={S.title}>Focus Loop</div>
            <div style={S.sub}>One task. Ten minutes. One sentence. Repeat.</div>
          </div>
          {/* <div style={{ display: "flex", gap: 10 }}>
            <button style={{ ...S.btn, ...S.secondary }} onClick={exportData}>
              Export
            </button>
            <button style={{ ...S.btn, ...S.danger }} onClick={resetAll}>
              Reset
            </button>
          </div> */}
          <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
            <select
              style={{ ...S.input, marginTop: 0, width: 160 }}
              value={state.theme || "sunset"}
              onChange={(e) => setState((s) => ({ ...s, theme: e.target.value }))}
              aria-label="Theme"
            >
              <option value="light">Light</option>
              <option value="sunset">Sunset</option>
              <option value="dark">Dark</option>
            </select>

            <button style={{ ...S.btn, ...S.secondary }} onClick={exportData}>
              Export
            </button>
            <button style={{ ...S.btn, ...S.danger }} onClick={resetAll}>
              Reset
            </button>
          </div>
        </div>

        <div style={S.grid(isWide)}>
          {/* LEFT */}
          <div style={{ ...S.card, opacity: state.mustWriteInsight ? 0.65 : 1 }}>
            <div style={S.rowBetween}>
              <label style={S.label}>What is the ONE thing you will work on?</label>
              <div style={S.pill}>{sessionsToday} sessions today</div>
            </div>

            <input
              style={S.input}
              maxLength={80}
              disabled={lockedFocus}
              value={state.focusText}
              onChange={(e) => setState((s) => ({ ...s, focusText: e.target.value }))}
              onKeyDown={(e) => e.key === "Enter" && start()}
              placeholder="Example: Finish 1 section of my assignment"
            />

            <div style={S.hint}>If it feels heavy, shrink it until it feels doable.</div>

            <div style={S.timer}>
              <div style={S.time}>{timeStr}</div>
              <div style={S.pill}>
                {state.running ? "focus mode" : state.mustWriteInsight ? "write 1 sentence" : "idle"}
              </div>

              <div style={S.btnRow}>
                <button
                  style={{ ...S.btn, ...S.primary, ...(state.running ? S.pulse : {}) }}
                  disabled={state.running || state.mustWriteInsight || !state.focusText.trim()}
                  onClick={start}
                >
                  Start 10 min
                </button>
                <button style={S.btn} disabled={!state.running} onClick={stopTimer}>
                  Stop
                </button>
                <button
                  style={S.btn}
                  disabled={state.running || state.mustWriteInsight}
                  onClick={restart}
                >
                  Restart 10
                </button>
              </div>
            </div>

            {/* Focus sound */}
            <div style={{ marginTop: 14 }}>
              <div style={S.sectionTitle}>Focus sound</div>

              <div style={{ display: "grid", gap: 10, marginTop: 10 }}>
                <select
                  style={S.input}
                  value={state.audio.trackId}
                  onChange={(e) => {
                    sound.stop();
                    if (musicRef.current) musicRef.current.pause();
                    setState((s) => ({
                      ...s,
                      audio: { ...s.audio, trackId: e.target.value, playing: false },
                    }));
                  }}
                >
                  <option value="none">No sound</option>

                  {/* Generated noise */}
                  <option value="brown">Brown noise</option>
                  <option value="pink">Pink noise</option>
                  <option value="white">White noise</option>
                  <option value="tone">Soft tone</option>

                  {/* MP3 music from public/audio */}
                  <optgroup label="Music">
                    {MUSIC_TRACKS.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </optgroup>
                </select>
                <div style={S.rowBetween}>
                  <button
                    style={{ ...S.btn, ...S.primary }}
                    disabled={state.audio.trackId === "none"}
                    onClick={toggleSound}
                  >
                    {state.audio.playing ? "Pause" : "Play"}
                  </button>
                </div>

                <div style={{ display: "grid", gap: 6 }}>
                  <label style={S.label}>Volume</label>
                  <input
                    type="range"
                    min="0"
                    max="0.6"
                    step="0.01"
                    value={state.audio.volume}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setState((s) => ({ ...s, audio: { ...s.audio, volume: v } }));
                      sound.setVolume(v);
                    }}
                  />
                </div>

                <div style={S.small}>
                  Tip: Brown/Pink noise helps focus without “music distraction”.
                </div>
              </div>
            </div>
          </div>

          {/* RIGHT */}
          <div style={S.card}>
            <div style={{ ...S.notice, ...(state.mustWriteInsight ? S.noticeOn : S.noticeOff) }}>
              <div style={S.noticeTitle}>After the timer ends:</div>
              <div style={S.noticeSub}>Write ONE sentence to close the loop (required).</div>

              <textarea
                style={{ ...S.textarea, opacity: state.mustWriteInsight ? 1 : 0.6 }}
                disabled={!state.mustWriteInsight}
                maxLength={200}
                value={insightDraft}
                onChange={(e) => setInsightDraft(e.target.value)}
                placeholder="Example: I avoid starting because I try to do it perfectly—small steps work."
              />

              <div style={S.rowBetween}>
                <div style={S.small}>{insightDraft.length}/200</div>
                <button
                  style={{ ...S.btn, ...S.primary }}
                  onClick={saveInsight}
                  disabled={!state.mustWriteInsight}
                >
                  Save insight
                </button>
              </div>
            </div>

            <div style={{ height: 12 }} />

            <div style={S.rowBetween}>
              <div>
                <div style={S.sectionTitle}>Recent insights</div>
                <div style={S.small}>Only the last 3 (no endless feed).</div>
              </div>
            </div>

            <div style={{ height: 10 }} />

            <div style={{ display: "grid", gap: 10 }}>
              {recentInsights.length === 0 ? (
                <div style={S.item}>
                  <div style={S.small}>
                    No insights yet. Finish one 10-minute loop and write a sentence.
                  </div>
                </div>
              ) : (
                recentInsights.map((it) => {
                  const d = new Date(it.ts);
                  return (
                    <div key={it.ts} style={S.item}>
                      <div style={S.itemTop}>
                        <div style={S.small}>{d.toLocaleString()}</div>
                        <div style={S.badge}>{(it.focus || "focus").slice(0, 20)}</div>
                      </div>
                      <div style={{ marginTop: 6 }}>{it.text}</div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

const baseStyles = {
  container: { maxWidth: 1400, width: "100%" },

  header: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
    marginBottom: 14,
  },
  title: { fontSize: 22, fontWeight: 800, letterSpacing: 0.2 },

  grid: (isWide) => ({
    display: "grid",
    gap: 16,
    gridTemplateColumns: isWide ? "1.15fr .85fr" : "1fr",
    alignItems: "start",
  }),

  rowBetween: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 10,
  },

  timer: {
    display: "grid",
    gap: 10,
    justifyItems: "center",
    padding: "18px 0 8px",
  },
  time: { fontSize: 56, fontWeight: 900, letterSpacing: 1 },

  btnRow: {
    display: "flex",
    gap: 10,
    flexWrap: "wrap",
    justifyContent: "center",
  },

  sectionTitle: { fontWeight: 800, marginTop: 6 },

  itemTop: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 10,
  },

  pulse: {
    boxShadow: "0 0 0 0 rgba(150, 210, 255, 0.4)",
  },
};

function getThemeStyles(theme = "sunset") {
  const themes = {
    light: {
      pageBg: "linear-gradient(180deg, #f4f7fb, #eef3f8)",
      text: "#243043",
      sub: "#6b7a90",
      cardBg: "linear-gradient(180deg, #ffffff, #f8fafc)",
      border: "#d8e1ec",
      shadow: "0 10px 24px rgba(40, 60, 90, 0.08)",
      inputBg: "#ffffff",
      inputBorder: "#d8e1ec",
      pillBg: "#f2f6fb",
      pillText: "#5f6f85",
      primaryBg: "linear-gradient(180deg, #cdefff, #b7e6ff)",
      primaryBorder: "#9fd6f3",
      dangerBg: "linear-gradient(180deg, #ffd6d6, #ffc1c1)",
      dangerBorder: "#f3a6a6",
      noticeOnBg: "linear-gradient(180deg, #eafaf0, #e1f6e9)",
      noticeOnBorder: "#b7ebc6",
      noticeOffBg: "linear-gradient(180deg, #fff6e1, #ffefcc)",
      noticeOffBorder: "#ffe0a3",
      badgeBg: "#f2f6fb",
    },

    // 🌅 Sunset theme (peach + lavender)
    sunset: {
      pageBg: "linear-gradient(180deg, #fff6f2, #f3f0ff)",
      text: "#2a2a3a",
      sub: "#6a5f7a",
      cardBg: "linear-gradient(180deg, #ffffff, #fff7fb)",
      border: "#e6d6f2",
      shadow: "0 12px 26px rgba(70, 40, 120, 0.10)",
      inputBg: "#ffffff",
      inputBorder: "#e6d6f2",
      pillBg: "linear-gradient(180deg, #ffe8dd, #efe7ff)",
      pillText: "#5c5070",
      primaryBg: "linear-gradient(180deg, #ffd9c8, #e6dcff)",
      primaryBorder: "#d9c8ff",
      dangerBg: "linear-gradient(180deg, #ffd3dc, #ffc3cd)",
      dangerBorder: "#f2a7b6",
      noticeOnBg: "linear-gradient(180deg, #eaffe9, #f1f0ff)",
      noticeOnBorder: "#cbeacb",
      noticeOffBg: "linear-gradient(180deg, #fff0dc, #f5eaff)",
      noticeOffBorder: "#f0d0a6",
      badgeBg: "linear-gradient(180deg, #ffe8dd, #f1ecff)",
    },

    dark: {
      pageBg: "radial-gradient(1200px 700px at 20% 0%, #101a26, #0b0f14)",
      text: "#e8f0fa",
      sub: "#8aa0b6",
      cardBg: "linear-gradient(180deg, rgba(255,255,255,.03), rgba(255,255,255,.02))",
      border: "#223040",
      shadow: "0 12px 30px rgba(0,0,0,.25)",
      inputBg: "#0e1520",
      inputBorder: "#223040",
      pillBg: "rgba(0,0,0,.12)",
      pillText: "#8aa0b6",
      primaryBg: "linear-gradient(180deg, rgba(110,231,255,.18), rgba(110,231,255,.08))",
      primaryBorder: "rgba(110,231,255,.35)",
      dangerBg: "linear-gradient(180deg, rgba(255,107,107,.18), rgba(255,107,107,.08))",
      dangerBorder: "rgba(255,107,107,.35)",
      noticeOnBg: "linear-gradient(180deg, rgba(125,255,178,.14), rgba(125,255,178,.06))",
      noticeOnBorder: "rgba(125,255,178,.35)",
      noticeOffBg: "linear-gradient(180deg, rgba(255,214,102,.10), rgba(255,214,102,.04))",
      noticeOffBorder: "rgba(255,214,102,.35)",
      badgeBg: "rgba(0,0,0,.12)",
    },
  };

  const t = themes[theme] || themes.sunset;

  return {
    ...baseStyles,

    page: {
      minHeight: "100vh",
      width: "100%",
      padding: 24,
      display: "flex",
      justifyContent: "center",
      alignItems: "flex-start",
      background: t.pageBg,
      color: t.text,
      fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Arial",
    },

    sub: { fontSize: 13, color: t.sub },

    card: {
      background: t.cardBg,
      border: `1px solid ${t.border}`,
      borderRadius: 20,
      padding: 18,
      boxShadow: t.shadow,
    },

    label: { fontSize: 12, color: t.sub },
    hint: { marginTop: 8, fontSize: 12, color: t.sub },
    small: { fontSize: 12, color: t.sub },

    input: {
      width: "100%",
      marginTop: 8,
      padding: "12px 14px",
      borderRadius: 14,
      border: `1px solid ${t.inputBorder}`,
      background: t.inputBg,
      color: t.text,
      outline: "none",
    },

    textarea: {
      width: "100%",
      padding: "12px 14px",
      borderRadius: 14,
      border: `1px solid ${t.inputBorder}`,
      background: t.inputBg,
      color: t.text,
      outline: "none",
      minHeight: 90,
      resize: "none",
    },

    pill: {
      fontSize: 12,
      color: t.pillText,
      border: `1px solid ${t.border}`,
      background: t.pillBg,
      padding: "6px 12px",
      borderRadius: 999,
    },

    btn: {
      border: `1px solid ${t.border}`,
      background: t.inputBg,
      color: t.text,
      padding: "10px 14px",
      borderRadius: 14,
      cursor: "pointer",
      fontWeight: 700,
    },

    primary: {
      background: t.primaryBg,
      borderColor: t.primaryBorder,
    },

    secondary: {
      background: t.pillBg,
    },

    danger: {
      background: t.dangerBg,
      borderColor: t.dangerBorder,
    },

    notice: {
      borderRadius: 18,
      padding: 14,
      border: `1px solid ${t.border}`,
      background: t.cardBg,
    },

    noticeOn: {
      borderColor: t.noticeOnBorder,
      background: t.noticeOnBg,
    },

    noticeOff: {
      borderColor: t.noticeOffBorder,
      background: t.noticeOffBg,
    },

    noticeTitle: { fontWeight: 900, marginBottom: 6 },
    noticeSub: { fontSize: 12, color: t.sub, marginBottom: 10 },

    item: {
      padding: "10px 14px",
      borderRadius: 14,
      border: `1px solid ${t.border}`,
      background: t.inputBg,
    },

    badge: {
      fontSize: 12,
      padding: "4px 10px",
      borderRadius: 999,
      border: `1px solid ${t.border}`,
      color: t.sub,
      background: t.badgeBg,
    },
  };
}


