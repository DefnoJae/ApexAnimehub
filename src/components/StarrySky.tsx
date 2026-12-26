import React from "react";

type Star = {
  x: number;
  y: number;
  radius: number;
  opacity: number;
  color: string;
  bright?: boolean;
  delay?: number;
  duration?: number;
};

const VIEW_WIDTH = 1600;
const VIEW_HEIGHT = 400;

// Fixed seed keeps the sky organic without a repeating pattern (and stable across renders).
function createRandom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Gentle cluster of slightly brighter / bluer stars toward the top-left corner.
function buildTopLeftCluster(random: () => number, cx: number, cy: number, radiusPx: number): Star[] {
  const cluster: Star[] = [];
  for (let i = 0; i < 9; i += 1) {
    const angle = (Math.PI * 2 * i) / 9 + Math.PI / 2; // points upward
    const distance = 30 + random() * 40;
    const x = cx + Math.cos(angle) * distance;
    const y = cy + Math.sin(angle) * distance;
    // Keep cluster within the viewport but pulled toward the top-left.
    cluster.push({
      x: Math.max(0, Math.min(VIEW_WIDTH, x)),
      y: Math.max(0, Math.min(VIEW_HEIGHT, y)),
      radius: 0.8 + random() * 1.2,
      opacity: 0.55 + random() * 0.3,
      color: i % 2 === 0 ? "#b5d4ff" : "#9fc4ff",
      bright: true,
    });
  }
  return cluster;
}

function buildStars(): Star[] {
  const random = createRandom(20261226);
  const stars: Star[] = [];
  // Slightly denser toward the top, like the reference sky.
  const skyY = () => Math.pow(random(), 1.3) * VIEW_HEIGHT;

  for (let i = 0; i < 720; i += 1) {
    stars.push({
      x: random() * VIEW_WIDTH,
      y: skyY(),
      radius: 0.35 + random() * 0.55,
      opacity: 0.1 + random() * 0.3,
      color: "#ffffff",
    });
  }

  // Top-left gentle cluster of slightly brighter / lavender-blue stars.
  const cluster = buildTopLeftCluster(random, VIEW_WIDTH * 0.22, VIEW_HEIGHT * 0.18, 60);
  stars.push(...cluster);

  for (let i = 0; i < 42; i += 1) {
    stars.push({
      x: random() * VIEW_WIDTH,
      y: skyY(),
      radius: 0.95 + random() * 0.55,
      opacity: 0.42 + random() * 0.3,
      color: "#f4f2ff",
      bright: random() < 0.35,
      delay: random() * -9,
      duration: 7 + random() * 4,
    });
  }

  const accentColors = ["#9fc4ff", "#c9b6ff", "#b5d4ff", "#d5c0ff"];
  const accents: Star[] = [];
  for (let i = 0; i < 11; i += 1) {
    const candidate = {
      x: random() * VIEW_WIDTH,
      y: Math.pow(random(), 1.15) * (VIEW_HEIGHT * 0.82),
      radius: 1.5 + random() * 0.8,
      opacity: 0.72 + random() * 0.22,
      color: accentColors[i % accentColors.length],
      bright: true,
      delay: random() * -9,
      duration: 6 + random() * 4,
    };
    // Keep the handful of brighter stars from clumping together.
    if (
      accents.some(
        (other) =>
          Math.hypot(other.x - candidate.x, other.y - candidate.y) < 95,
      )
    ) {
      i -= 1;
      continue;
    }
    accents.push(candidate);
  }

  return [...stars, ...accents];
}

const STARS = buildStars();

export function StarrySky() {
  return (
    <div className="my-library-stars" aria-hidden="true">
      <svg
        viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
        preserveAspectRatio="xMidYMin slice"
        focusable="false"
      >
        {STARS.map((star, index) => {
          const circle = (
            <circle
              key={index}
              cx={star.x.toFixed(1)}
              cy={star.y.toFixed(1)}
              r={star.radius.toFixed(2)}
              fill={star.color}
              opacity={star.opacity.toFixed(2)}
            />
          );
          if (!star.bright) return circle;
          return (
            <g
              key={index}
              className="star-twinkle"
              style={{
                animationDelay: `${(star.delay ?? 0).toFixed(2)}s`,
                animationDuration: `${(star.duration ?? 8).toFixed(2)}s`,
              }}
            >
              {star.opacity > 0.65 && (
                <circle
                  cx={star.x.toFixed(1)}
                  cy={star.y.toFixed(1)}
                  r={(star.radius * 2.9).toFixed(2)}
                  fill={star.color}
                  opacity="0.09"
                />
              )}
              {circle}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
