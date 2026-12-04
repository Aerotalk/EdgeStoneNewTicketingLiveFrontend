import React, { useMemo } from 'react';
import { useTheme } from '../../contexts/ThemeContext';

interface FlakeConfig {
    id: number;
    left: string;
    size: number;
    opacity: number;
    duration: string;
    delay: string;
    drift: string;
    variant: 'crystal' | 'dot';
}

interface BulbConfig {
    id: number;
    cx: number;
    cy: number;
    color: string;
    glow: string;
    delay: string;
}

/**
 * Classy, unmistakable yet non-intrusive Winter Christmas overlay:
 * - Delicate festive fairy-light garland along the very top edge
 * - Crisp, gently drifting ice-blue & frosted snowflakes
 * - Subtle frosted winter pine silhouette tucked into the bottom-left/right corners
 * Renders zero DOM nodes when default theme is active, uses pointer-events: none,
 * and hides automatically in print/PDF output.
 */
export const ChristmasThemeOverlay: React.FC = () => {
    const { isChristmas } = useTheme();

    const flakes = useMemo<FlakeConfig[]>(() => {
        const seeds = [
            { left: 3, size: 14, op: 0.62, dur: 16, del: -2, drift: 18, v: 'crystal' },
            { left: 8, size: 6, op: 0.55, dur: 13, del: -7, drift: -14, v: 'dot' },
            { left: 13, size: 12, op: 0.52, dur: 19, del: -11, drift: 16, v: 'crystal' },
            { left: 19, size: 5, op: 0.50, dur: 14, del: -4, drift: -12, v: 'dot' },
            { left: 24, size: 16, op: 0.58, dur: 21, del: -15, drift: 20, v: 'crystal' },
            { left: 29, size: 6, op: 0.48, dur: 15, del: -9, drift: -16, v: 'dot' },
            { left: 34, size: 11, op: 0.50, dur: 18, del: -3, drift: 14, v: 'crystal' },
            { left: 40, size: 7, op: 0.52, dur: 14, del: -12, drift: -15, v: 'dot' },
            { left: 45, size: 15, op: 0.56, dur: 22, del: -6, drift: 18, v: 'crystal' },
            { left: 51, size: 5.5, op: 0.50, dur: 13, del: -10, drift: -12, v: 'dot' },
            { left: 56, size: 13, op: 0.54, dur: 20, del: -17, drift: 15, v: 'crystal' },
            { left: 62, size: 6, op: 0.50, dur: 15, del: -5, drift: -18, v: 'dot' },
            { left: 67, size: 16, op: 0.60, dur: 23, del: -13, drift: 16, v: 'crystal' },
            { left: 73, size: 5, op: 0.48, dur: 14, del: -8, drift: -14, v: 'dot' },
            { left: 78, size: 12, op: 0.54, dur: 19, del: -1, drift: 20, v: 'crystal' },
            { left: 83, size: 6.5, op: 0.52, dur: 16, del: -14, drift: -15, v: 'dot' },
            { left: 88, size: 15, op: 0.58, dur: 21, del: -9, drift: 14, v: 'crystal' },
            { left: 93, size: 6, op: 0.52, dur: 15, del: -4, drift: -16, v: 'dot' },
            { left: 97, size: 13, op: 0.55, dur: 18, del: -11, drift: -12, v: 'crystal' },
            { left: 16, size: 10, op: 0.46, dur: 24, del: -19, drift: 15, v: 'crystal' },
            { left: 48, size: 11, op: 0.48, dur: 20, del: -16, drift: -14, v: 'crystal' },
            { left: 75, size: 14, op: 0.52, dur: 22, del: -18, drift: 17, v: 'crystal' },
        ] as const;

        return seeds.map((s, idx) => ({
            id: idx,
            left: `${s.left}%`,
            size: s.size,
            opacity: s.op,
            duration: `${s.dur}s`,
            delay: `${s.del}s`,
            drift: `${s.drift}px`,
            variant: s.v,
        }));
    }, []);

    // Subtle festive fairy lights draped along the very top edge
    const bulbs = useMemo<BulbConfig[]>(() => {
        const palette = [
            { color: '#dc2626', glow: 'rgba(220, 38, 38, 0.55)' },   // Holly Red
            { color: '#15803d', glow: 'rgba(21, 128, 61, 0.50)' },   // Pine Green
            { color: '#d97706', glow: 'rgba(245, 158, 11, 0.55)' },  // Warm Gold
            { color: '#2563eb', glow: 'rgba(59, 130, 246, 0.50)' },  // Winter Ice Blue
        ];
        const count = 24;
        const result: BulbConfig[] = [];
        for (let i = 0; i < count; i++) {
            const p = palette[i % palette.length];
            const x = 25 + i * 60;
            // Gentle scalloped wave height
            const wavePhase = (i % 4);
            const y = wavePhase === 0 || wavePhase === 3 ? 11 : 16;
            result.push({
                id: i,
                cx: x,
                cy: y,
                color: p.color,
                glow: p.glow,
                delay: `${(i % 5) * 0.6}s`,
            });
        }
        return result;
    }, []);

    if (!isChristmas) return null;

    return (
        <div
            aria-hidden="true"
            className="christmas-overlay pointer-events-none select-none fixed inset-0 z-[60] overflow-hidden print:hidden"
        >
            {/* Delicate Festive Garland & Warm Twinkling Fairy Lights along the Top Edge */}
            <div className="fixed top-0 inset-x-0 h-7 overflow-hidden">
                <svg
                    viewBox="0 0 1440 28"
                    preserveAspectRatio="none"
                    className="w-full h-7"
                >
                    {/* Thin scalloped pine wire */}
                    <path
                        d="M0,4 Q120,18 240,5 T480,5 T720,5 T960,5 T1200,5 T1440,5"
                        fill="none"
                        stroke="#166534"
                        strokeWidth="1.4"
                        strokeOpacity="0.45"
                    />
                    {bulbs.map((b) => (
                        <g
                            key={b.id}
                            className="christmas-bulb"
                            style={{ animationDelay: b.delay }}
                        >
                            {/* Soft glow halo */}
                            <circle cx={b.cx} cy={b.cy} r="6.5" fill={b.glow} opacity="0.32" />
                            {/* Tiny socket cap */}
                            <rect x={b.cx - 1.5} y={b.cy - 5.5} width="3" height="2.6" rx="0.6" fill="#14532d" opacity="0.65" />
                            {/* Bulb glass */}
                            <ellipse cx={b.cx} cy={b.cy} rx="2.7" ry="3.8" fill={b.color} opacity="0.88" />
                            {/* Tiny specular highlight */}
                            <circle cx={b.cx - 0.8} cy={b.cy - 1.1} r="0.8" fill="#ffffff" opacity="0.85" />
                        </g>
                    ))}
                </svg>
            </div>

            {/* Subtle Frosted Pine Tree Silhouette Watermark in Bottom-Right Corner */}
            <svg
                width="170"
                height="110"
                viewBox="0 0 170 110"
                fill="none"
                className="fixed bottom-0 right-16 opacity-[0.14]"
            >
                {/* Small left pine */}
                <path d="M46 105 L46 92" stroke="#166534" strokeWidth="3" strokeLinecap="round" />
                <path d="M46 42 L26 70 L34 70 L20 94 L72 94 L58 70 L66 70 Z" fill="#15803d" />
                {/* Taller center pine */}
                <path d="M98 105 L98 90" stroke="#14532d" strokeWidth="3.5" strokeLinecap="round" />
                <path d="M98 18 L74 52 L84 52 L66 76 L76 76 L62 96 L134 96 L120 76 L130 76 L112 52 L122 52 Z" fill="#166534" />
                {/* Tiny golden star on top */}
                <circle cx="98" cy="14" r="3" fill="#d97706" />
                {/* Right small pine */}
                <path d="M142 105 L142 94" stroke="#166534" strokeWidth="2.5" strokeLinecap="round" />
                <path d="M142 54 L126 78 L133 78 L122 96 L162 96 L151 78 L158 78 Z" fill="#1e40af" opacity="0.55" />
            </svg>

            {/* Crisp Gently Drifting Snowflakes */}
            {flakes.map((f) => (
                <span
                    key={f.id}
                    className="christmas-snowflake"
                    style={
                        {
                            left: f.left,
                            opacity: f.opacity,
                            animationDuration: f.duration,
                            animationDelay: f.delay,
                            '--snow-drift': f.drift,
                        } as React.CSSProperties
                    }
                >
                    {f.variant === 'crystal' ? (
                        <svg
                            width={f.size}
                            height={f.size}
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="#60a5fa"
                            strokeWidth="2"
                            strokeLinecap="round"
                            style={{ filter: 'drop-shadow(0 0 2px rgba(255,255,255,0.9))' }}
                        >
                            <line x1="12" y1="2" x2="12" y2="22" />
                            <line x1="2" y1="12" x2="22" y2="12" />
                            <line x1="4.93" y1="4.93" x2="19.07" y2="19.07" />
                            <line x1="19.07" y1="4.93" x2="4.93" y2="19.07" />
                            <circle cx="12" cy="12" r="2.2" fill="#e0f2fe" stroke="#60a5fa" strokeWidth="1.5" />
                        </svg>
                    ) : (
                        <span
                            style={{
                                display: 'block',
                                width: `${f.size}px`,
                                height: `${f.size}px`,
                                borderRadius: '9999px',
                                backgroundColor: '#93c5fd',
                                border: '1px solid rgba(255, 255, 255, 0.9)',
                                boxShadow: '0 0 6px rgba(96, 165, 250, 0.55)',
                            }}
                        />
                    )}
                </span>
            ))}
        </div>
    );
};
