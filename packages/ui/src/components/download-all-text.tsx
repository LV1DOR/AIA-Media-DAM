"use client";
import { useI18n } from "./locale-provider";

import { useRef } from "react";
import VariableProximity from "./react-bits/VariableProximity";
export function DownloadAllText({ count }: { count: number }) {
  const { tr } = useI18n();
  const container = useRef<HTMLSpanElement>(null);
  return (
    <span ref={container} className="download-variable-label">
      <VariableProximity
        label={tr("Download all ({v0} files)", { v0: count })}
        containerRef={container}
        fromFontVariationSettings="'wght' 500, 'opsz' 14"
        toFontVariationSettings="'wght' 1000, 'opsz' 40"
        radius={100}
        falloff="linear"
        smoothing={0.2}
        scale={1}
        lift={0}
        idleWave={false}
        fontSize={14}
      />
    </span>
  );
}
