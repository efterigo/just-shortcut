import React, { useEffect, useMemo, useRef, useState } from 'react';
import { backdropToObjectUrl, type BackdropTexture } from '../lib/backdrop';
import { buildDisplacementMapUrl } from '../lib/glassOptics';
import { GLASS_SDF_CORNER, RADIAL_GAP_PX } from '../lib/radialGeometry';

interface SvgRefractionLayerProps {
  stageSize: number;
  slotCount: number;
  rotationOffsetDeg: number;
  innerR: number;
  outerR: number;
  hubR: number;
  paths: string[];
  backdrop: BackdropTexture | null;
}

/** Max refraction offset ≈ 40px → encode the map with ±48px headroom. */
const DISPLACEMENT_SCALE = 96;

/**
 * SVG fallback for environments without WebGL2: the captured backdrop is refracted through a
 * baked displacement map (same optics as the shader) with three channel-offset passes for
 * chromatic aberration, then clipped to the glass shapes.
 */
export const SvgRefractionLayer: React.FC<SvgRefractionLayerProps> = ({
  stageSize,
  slotCount,
  rotationOffsetDeg,
  innerR,
  outerR,
  hubR,
  paths,
  backdrop,
}) => {
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const latestUrlRef = useRef<string | null>(null);

  useEffect(() => {
    latestUrlRef.current = imageUrl;
  }, [imageUrl]);

  useEffect(
    () => () => {
      if (latestUrlRef.current) URL.revokeObjectURL(latestUrlRef.current);
    },
    []
  );

  useEffect(() => {
    let cancelled = false;
    if (!backdrop) {
      setImageUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      return;
    }

    void backdropToObjectUrl(backdrop).then((url) => {
      if (cancelled) {
        if (url) URL.revokeObjectURL(url);
        return;
      }
      setImageUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return url;
      });
    });

    return () => {
      cancelled = true;
    };
  }, [backdrop]);

  const mapUrl = useMemo(
    () =>
      buildDisplacementMapUrl(
        stageSize,
        {
          slotCount,
          rotationOffsetDeg,
          innerR,
          outerR,
          hubR,
          gap: RADIAL_GAP_PX,
          corner: GLASS_SDF_CORNER,
          ior: 1.4,
        },
        DISPLACEMENT_SCALE
      ),
    [stageSize, slotCount, rotationOffsetDeg, innerR, outerR, hubR]
  );

  const c = stageSize / 2;
  const channel = (r: number, g: number, b: number) =>
    `${r} 0 0 0 0  0 ${g} 0 0 0  0 0 ${b} 0 0  0 0 0 1 0`;

  return (
    <svg
      className="pointer-events-none absolute inset-0"
      width={stageSize}
      height={stageSize}
      viewBox={`0 0 ${stageSize} ${stageSize}`}
      aria-hidden="true"
    >
      <defs>
        <clipPath id="lg-fallback-clip">
          {paths.map((d, i) => (
            <path key={i} d={d} />
          ))}
          <circle cx={c} cy={c} r={hubR} />
        </clipPath>
        <filter
          id="lg-fallback-refract"
          filterUnits="userSpaceOnUse"
          x={0}
          y={0}
          width={stageSize}
          height={stageSize}
          colorInterpolationFilters="sRGB"
        >
          {mapUrl && (
            <feImage
              href={mapUrl}
              x={0}
              y={0}
              width={stageSize}
              height={stageSize}
              preserveAspectRatio="none"
              result="map"
            />
          )}
          <feDisplacementMap in="SourceGraphic" in2="map" scale={DISPLACEMENT_SCALE * 1.11} xChannelSelector="R" yChannelSelector="G" result="dr" />
          <feDisplacementMap in="SourceGraphic" in2="map" scale={DISPLACEMENT_SCALE} xChannelSelector="R" yChannelSelector="G" result="dg" />
          <feDisplacementMap in="SourceGraphic" in2="map" scale={DISPLACEMENT_SCALE * 0.88} xChannelSelector="R" yChannelSelector="G" result="db" />
          <feColorMatrix in="dr" type="matrix" values={channel(1, 0, 0)} result="r" />
          <feColorMatrix in="dg" type="matrix" values={channel(0, 1, 0)} result="g" />
          <feColorMatrix in="db" type="matrix" values={channel(0, 0, 1)} result="b" />
          <feBlend in="r" in2="g" mode="screen" result="rg" />
          <feBlend in="rg" in2="b" mode="screen" />
        </filter>
      </defs>

      {imageUrl && mapUrl && (
        <g clipPath="url(#lg-fallback-clip)">
          <image
            href={imageUrl}
            x={0}
            y={0}
            width={stageSize}
            height={stageSize}
            preserveAspectRatio="none"
            filter="url(#lg-fallback-refract)"
          />
        </g>
      )}
    </svg>
  );
};
