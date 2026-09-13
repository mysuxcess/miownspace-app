// main/video/remotion/src/Root.tsx
//
// VERIFY AGAINST YOUR INSTALLED REMOTION VERSION: `calculateMetadata` is
// a Remotion v4 Composition prop for computing duration/fps/size from
// props at render time (needed here since total video length depends on
// how many slides were narrated and how long each clip is — not knowable
// upfront). If your installed version's API differs, check Remotion's
// current docs for the equivalent (older versions used
// `defaultProps` + a fixed `durationInFrames` and required the caller to
// pass the right duration into `renderMedia` directly instead).

import React from 'react';
import { Composition } from 'remotion';
import { MibookVideo, mibookVideoSchema, MibookVideoProps, CLOSING_CARD_SECONDS } from './MibookVideo';

const FALLBACK_FPS = 30;
const FALLBACK_SLIDE_SECONDS = 4;

export const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id="MibookVideo"
      component={MibookVideo}
      schema={mibookVideoSchema}
      durationInFrames={FALLBACK_FPS * FALLBACK_SLIDE_SECONDS}
      fps={FALLBACK_FPS}
      width={1920}
      height={1080}
      defaultProps={{ slides: [] }}
      calculateMetadata={async ({ props }) => {
        const totalSeconds = (props.slides || []).reduce(
          (sum, s) => sum + (s.durationSeconds || FALLBACK_SLIDE_SECONDS),
          0
        ) + CLOSING_CARD_SECONDS;
        return {
          durationInFrames: Math.max(FALLBACK_FPS, Math.round(totalSeconds * FALLBACK_FPS)),
        };
      }}
    />
  );
};
