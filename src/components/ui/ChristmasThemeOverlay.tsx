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
    isStar: boolean;
}

/**
 * Ultra-subtle, non-intrusive winter snow & frost accent overlay.
 * Renders zero DOM nodes when the default theme is active, uses pointer-events: none
 * so it never blocks clicks/scrolls, and respects prefers-reduced-motion.
 */
export const ChristmasThemeOverlay: React.FC = () => {
    const { isChristmas } = useTheme();

    const flakes = useMemo<FlakeConfig[]>(() => {
        // Deterministic positions so there is no layout/render jitter
        const seeds = [
            { left: 4, size: 4, op: 0.34, dur: 19, del: -2, drift: 14, star: false },
            { left: 10, size: 11, op: 0.24, dur: 26, del: -11, drift: -18, star: true },
            { left: 17, size: 3.5, op: 0.28, dur: 17, del: -6, drift: 12, star: false },
            { left: 24, size: 5, op: 0.30, dur: 22, del: -15, drift: -14, star: false },
            { left: 31, size: 3, op: 0.26, dur: 20, del: -4, drift: 16, star: false },
            { left: 38, size: 10, op: 0.22, dur: 28, del: -19, drift: -12, star: true },
            { left: 45, size: 4, op: 0.30, dur: 18, del: -8, drift: 10, star: false },
            { left: 52, size: 3.5, op: 0.25, dur: 23, del: -13, drift: -16, star: false },
            { left: 59, size: 5, op: 0.32, dur: 21, del: -5, drift: 18, star: false },
            { left: 66, size: 11, op: 0.22, dur: 29, del: -21, drift: -14, star: true },
            { left: 73, size: 3.5, op: 0.28, dur: 18, del: -9, drift: 12, star: false },
            { left: 80, size: 4.5, op: 0.30, dur: 24, del: -16, drift: -18, star: false },
            { left: 87, size: 3, op: 0.26, dur: 19, del: -3, drift: 14, star: false },
            { left: 93, size: 10, op: 0.24, dur: 27, del: -14, drift: -12, star: true },
            { left: 14, size: 4, op: 0.24, dur: 25, del: -18, drift: 15, star: false },
            { left: 48, size: 4.5, op: 0.26, dur: 22, del: -10, drift: -15, star: false },
            { left: 77, size: 3.5, op: 0.25, dur: 20, del: -7, drift: 13, star: false },
            { left: 96, size: 4, op: 0.28, dur: 23, del: -12, drift: -10, star: false },
        ];
        return seeds.map((s, idx) => ({
            id: idx,
            left: `${s.left}%`,
            size: s.size,
            opacity: s.op,
            duration: `${s.dur}s`,
            delay: `${s.del}s`,
            drift: `${s.drift}px`,
            isStar: s.star,
        }));
    }, []);

    if (!isChristmas) return null;

    return (
        <div
            aria-hidden="true"
            className="christmas-overlay pointer-events-none select-none fixed inset-0 z-[25] overflow-hidden print:hidden"
        >
            {/* Delicate 2.5px festive winter ribbon at the very top edge */}
            <div
                className="fixed top-0 inset-x-0 h-[2.5px] opacity-80"
                style={{
                    background: 'linear-gradient(90deg, #b91c1c 0%, #15803d 28%, #93c5fd 52%, #b45309 76%, #b91c1c 100%)',
                }}
            />

            {/* Soft frosted top-corner winter glow */}
            <div
                className="fixed -top-20 -right-20 w-72 h-72 rounded-full opacity-40"
                style={{
                    background: 'radial-gradient(circle, rgba(186, 230, 253, 0.45) 0%, rgba(186, 230, 253, 0) 70%)',
                }}
            />
            <div
                className="fixed -top-24 -left-16 w-64 h-64 rounded-full opacity-35"
                style={{
                    background: 'radial-gradient(circle, rgba(220, 252, 231, 0.4) 0%, rgba(220, 252, 231, 0) 70%)',
                }}
            />

            {/* Gentle drifting snowflakes */}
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
                    {f.isStar ? (
                        <svg
                            width={f.size}
                            height={f.size}
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="#93b4d8"
                            strokeWidth="1.8"
                            strokeLinecap="round"
                        >
                            <line x1="12" y1="2" x2="12" y2="22" />
                            <line x1="2" y1="12" x2="22" y2="12" />
                            <line x1="4.93" y1="4.93" x2="19.07" y2="19.07" />
                            <line x1="19.07" y1="4.93" x2="4.93" y2="19.07" />
                        </svg>
                    ) : (
                        <span
                            style={{
                                display: 'block',
                                width: `${f.size}px`,
                                height: `${f.size}px`,
                                borderRadius: '9999px',
                                backgroundColor: '#b6d0eb',
                                boxShadow: '0 0 4px rgba(147, 197, 253, 0.45)',
                            }}
                        />
                    )}
                </span>
            ))}
        </div>
    );
};
