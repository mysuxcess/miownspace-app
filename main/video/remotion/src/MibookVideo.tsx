// main/video/remotion/src/MibookVideo.tsx
//
// One <Sequence> per slide, each sized to that slide's real narration
// duration (durationSeconds, measured by ffprobe in narration-generator.js)
// so audio and visuals stay in sync — this is why narration must run
// before render, not the other way around.

import React from 'react';
import { AbsoluteFill, Audio, Sequence, interpolate, useCurrentFrame, useVideoConfig } from 'remotion';
import { z } from 'zod';

// Prop types are declared via Zod (Remotion v4's expected pattern for
// getting correct type inference through Composition + calculateMetadata
// — a plain TS interface alone leaves both typed as Record<string, unknown>).
export const slideSchema = z.object({
  slide: z.number(),
  title: z.string(),
  bullets: z.array(z.string()).optional(),
  narration: z.string(),
  narrationAudioPath: z.string().optional(),
  durationSeconds: z.number(),
});

export const mibookVideoSchema = z.object({
  slides: z.array(slideSchema),
});

export type MibookSlide = z.infer<typeof slideSchema>;
export type MibookVideoProps = z.infer<typeof mibookVideoSchema>;

const GOLD = '#c9a24b';
const BG = '#05050b';
const TEXT = '#f5f6ff';

function SlideScene({ slide, index, total }: { slide: MibookSlide; index: number; total: number }) {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();

  const enter = interpolate(frame, [0, 15], [0, 1], { extrapolateRight: 'clamp' });
  const enterY = interpolate(frame, [0, 15], [24, 0], { extrapolateRight: 'clamp' });
  // Fade out over the last 12 frames so cuts between slides aren't a hard pop.
  const exit = interpolate(frame, [durationInFrames - 12, durationInFrames], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const opacity = Math.min(enter, exit);

  return (
    <AbsoluteFill style={{ backgroundColor: BG, color: TEXT, fontFamily: 'sans-serif' }}>
      {/* Gold accent rail — the one recurring visual motif across every slide */}
      <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 10, backgroundColor: GOLD, opacity }} />

      <div
        style={{
          position: 'absolute',
          left: 90,
          top: '50%',
          transform: `translateY(calc(-50% + ${enterY}px))`,
          opacity,
          maxWidth: '70%',
        }}
      >
        <div style={{ fontSize: 18, letterSpacing: 6, color: GOLD, marginBottom: 16 }}>
          SLIDE {slide.slide} OF {total}
        </div>
        <div style={{ fontSize: 58, fontWeight: 700, marginBottom: 28, lineHeight: 1.15 }}>{slide.title}</div>

        {(slide.bullets || []).map((bullet, i) => {
          const bulletStart = 20 + i * 10;
          const bulletOpacity = interpolate(frame, [bulletStart, bulletStart + 12], [0, 1], {
            extrapolateLeft: 'clamp',
            extrapolateRight: 'clamp',
          });
          const bulletX = interpolate(frame, [bulletStart, bulletStart + 12], [16, 0], {
            extrapolateLeft: 'clamp',
            extrapolateRight: 'clamp',
          });
          return (
            <div
              key={i}
              style={{
                opacity: bulletOpacity,
                transform: `translateX(${bulletX}px)`,
                fontSize: 30,
                marginBottom: 14,
                display: 'flex',
                gap: 14,
              }}
            >
              <span style={{ color: GOLD }}>—</span>
              <span>{bullet}</span>
            </div>
          );
        })}
      </div>

      {/* Progress dots: one per slide, current one lit gold */}
      <div style={{ position: 'absolute', bottom: 48, left: 90, display: 'flex', gap: 10 }}>
        {Array.from({ length: total }).map((_, i) => (
          <div
            key={i}
            style={{
              width: 10,
              height: 10,
              borderRadius: '50%',
              backgroundColor: i === index ? GOLD : 'rgba(255,255,255,0.25)',
            }}
          />
        ))}
      </div>

      {slide.narrationAudioPath ? <Audio src={slide.narrationAudioPath} /> : null}
    </AbsoluteFill>
  );
}

function ClosingCard() {
  const frame = useCurrentFrame();
  const opacity = interpolate(frame, [0, 20], [0, 1], { extrapolateRight: 'clamp' });
  return (
    <AbsoluteFill
      style={{
        backgroundColor: BG,
        color: TEXT,
        fontFamily: 'sans-serif',
        alignItems: 'center',
        justifyContent: 'center',
        opacity,
      }}
    >
      <div style={{ fontSize: 40, fontWeight: 700, letterSpacing: 4, color: GOLD }}>MIBOOK</div>
    </AbsoluteFill>
  );
}

const CLOSING_CARD_SECONDS = 2;
export { CLOSING_CARD_SECONDS };

export function MibookVideo({ slides }: MibookVideoProps) {
  const { fps } = useVideoConfig();
  let startFrame = 0;
  const sequences = slides.map((slide, index) => {
    const durationInFrames = Math.max(1, Math.round(slide.durationSeconds * fps));
    const node = (
      <Sequence key={slide.slide} from={startFrame} durationInFrames={durationInFrames}>
        <SlideScene slide={slide} index={index} total={slides.length} />
      </Sequence>
    );
    startFrame += durationInFrames;
    return node;
  });

  const closingFrames = Math.round(CLOSING_CARD_SECONDS * fps);
  sequences.push(
    <Sequence key="closing" from={startFrame} durationInFrames={closingFrames}>
      <ClosingCard />
    </Sequence>
  );

  return <AbsoluteFill>{sequences}</AbsoluteFill>;
}
