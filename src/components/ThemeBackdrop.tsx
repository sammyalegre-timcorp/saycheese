import {
  Camera,
  CandyCane,
  CloudSnow,
  Crown,
  Flower2,
  Gamepad2,
  Ghost,
  Gift,
  Heart,
  Leaf,
  Moon,
  Snowflake,
  Sparkles,
  Sprout,
  Star,
  Sun,
  TreePine,
  Waves,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import {
  resolveThemeStyle,
  type BoothTheme,
  type ThemeStyleId,
} from '../shared/types.ts';

interface ThemeBackdropProps {
  theme?: Partial<BoothTheme> | null;
  muted?: boolean;
}

interface MotifSpec {
  id: number;
  left: string;
  top: string;
  size: number;
  duration: string;
  delay: string;
  rotation: number;
  opacity: number;
  color: 'accent' | 'ink' | 'muted' | 'gold' | 'mint' | 'rose' | 'white';
  iconIndex: number;
}

const STYLE_LABELS: Record<ThemeStyleId, string> = {
  editorial: 'Classic Studio',
  christmas: 'Snowfall & Holly',
  pixel: '8-Bit CRT Arcade',
  cutesy: 'Bubbly Pastel Hearts',
  gala: 'Champagne Sparkle',
  botanical: 'Drifting Botanicals',
  neon: 'Synth Grid Glow',
  coastal: 'Breezy Seafoam',
  autumn: 'Falling Harvest Leaves',
  monochrome: 'Gallery Lines',
  spooky: 'Midnight Haunt',
  royal: 'Starlight Crown',
  sunshine: 'Golden Sunbeams',
  matcha: 'Warm Cafe Leaves',
  sakura: 'Drifting Petals',
  coral: 'Tropical Sunset',
  winter: 'Glacial Snowfall',
};

export function getThemeStyleLabel(style: ThemeStyleId): string {
  return STYLE_LABELS[style] || 'Classic Studio';
}

const STYLE_EMBLEMS: Record<ThemeStyleId, LucideIcon> = {
  editorial: Camera,
  christmas: Snowflake,
  pixel: Gamepad2,
  cutesy: Heart,
  gala: Sparkles,
  botanical: Leaf,
  neon: Zap,
  coastal: Waves,
  autumn: Leaf,
  monochrome: Camera,
  spooky: Ghost,
  royal: Crown,
  sunshine: Sun,
  matcha: Sprout,
  sakura: Flower2,
  coral: Sun,
  winter: CloudSnow,
};

interface StyleMotionConfig {
  icons: LucideIcon[];
  animationClass: string;
  count: number;
  baseOpacity: number;
  pixelBlocks?: boolean;
}

const STYLE_CONFIG: Partial<Record<ThemeStyleId, StyleMotionConfig>> = {
  christmas: {
    icons: [Snowflake, Star, Gift, TreePine, CandyCane],
    animationClass: 'theme-anim-fall',
    count: 16,
    baseOpacity: 0.24,
  },
  winter: {
    icons: [Snowflake, CloudSnow, Sparkles],
    animationClass: 'theme-anim-fall',
    count: 16,
    baseOpacity: 0.26,
  },
  pixel: {
    icons: [Gamepad2, Star, Zap],
    animationClass: 'theme-anim-pixel',
    count: 14,
    baseOpacity: 0.22,
    pixelBlocks: true,
  },
  cutesy: {
    icons: [Heart, Sparkles, Flower2],
    animationClass: 'theme-anim-float',
    count: 15,
    baseOpacity: 0.25,
  },
  gala: {
    icons: [Sparkles, Star],
    animationClass: 'theme-anim-twinkle',
    count: 16,
    baseOpacity: 0.26,
  },
  neon: {
    icons: [Zap, Star, Sparkles],
    animationClass: 'theme-anim-neon',
    count: 13,
    baseOpacity: 0.28,
  },
  sakura: {
    icons: [Flower2, Heart, Sparkles],
    animationClass: 'theme-anim-diagonal',
    count: 15,
    baseOpacity: 0.25,
  },
  autumn: {
    icons: [Leaf, Sparkles, Sun],
    animationClass: 'theme-anim-fall',
    count: 14,
    baseOpacity: 0.24,
  },
  botanical: {
    icons: [Leaf, Sprout, Flower2],
    animationClass: 'theme-anim-sway',
    count: 12,
    baseOpacity: 0.2,
  },
  matcha: {
    icons: [Sprout, Leaf, Sparkles],
    animationClass: 'theme-anim-sway',
    count: 11,
    baseOpacity: 0.19,
  },
  spooky: {
    icons: [Ghost, Moon, Sparkles, Star],
    animationClass: 'theme-anim-sway',
    count: 13,
    baseOpacity: 0.24,
  },
  coastal: {
    icons: [Waves, Sun, Sparkles],
    animationClass: 'theme-anim-float',
    count: 12,
    baseOpacity: 0.2,
  },
  coral: {
    icons: [Sun, Flower2, Sparkles],
    animationClass: 'theme-anim-float',
    count: 12,
    baseOpacity: 0.22,
  },
  sunshine: {
    icons: [Sun, Flower2, Sparkles],
    animationClass: 'theme-anim-twinkle',
    count: 14,
    baseOpacity: 0.24,
  },
  royal: {
    icons: [Crown, Sparkles, Star],
    animationClass: 'theme-anim-twinkle',
    count: 13,
    baseOpacity: 0.22,
  },
  monochrome: {
    icons: [Star, Sparkles],
    animationClass: 'theme-anim-twinkle',
    count: 6,
    baseOpacity: 0.1,
  },
};

function buildMotifs(style: ThemeStyleId, count: number): MotifSpec[] {
  // Deterministic positions spread across viewport edges & corners so text stays clean
  const lanes = [
    {left: 4, top: 8},
    {left: 93, top: 12},
    {left: 12, top: 76},
    {left: 88, top: 78},
    {left: 24, top: 18},
    {left: 78, top: 22},
    {left: 6, top: 44},
    {left: 94, top: 48},
    {left: 34, top: 88},
    {left: 68, top: 86},
    {left: 52, top: 6},
    {left: 18, top: 60},
    {left: 84, top: 64},
    {left: 42, top: 12},
    {left: 62, top: 10},
    {left: 74, top: 92},
  ];
  const colorCycle: MotifSpec['color'][] =
    style === 'christmas'
      ? ['accent', 'mint', 'gold', 'accent', 'white']
      : style === 'pixel'
        ? ['accent', 'ink', 'gold']
        : style === 'cutesy'
          ? ['accent', 'rose', 'gold']
          : style === 'gala'
            ? ['accent', 'gold', 'white']
            : style === 'spooky'
              ? ['accent', 'muted', 'gold']
              : ['accent', 'muted', 'accent', 'ink'];

  const isFalling = style === 'christmas' || style === 'winter' || style === 'autumn' || style === 'sakura';

  return Array.from({length: count}, (_, i) => {
    const lane = lanes[i % lanes.length];
    return {
      id: i,
      left: `${lane.left}%`,
      top: isFalling ? `${-8 - (i % 4) * 14}%` : `${lane.top}%`,
      size: 16 + (i % 4) * 7,
      duration: `${isFalling ? 11 + (i % 5) * 3.2 : 5.5 + (i % 4) * 1.9}s`,
      delay: `${-((i * 1.7) % 10).toFixed(1)}s`,
      rotation: (i % 2 === 0 ? 1 : -1) * (8 + (i % 5) * 7),
      opacity: 0.72 + (i % 3) * 0.14,
      color: colorCycle[i % colorCycle.length],
      iconIndex: i,
    };
  });
}

function getMotifColor(color: MotifSpec['color']): string {
  switch (color) {
    case 'gold':
      return '#D4A843';
    case 'mint':
      return '#1F6A4A';
    case 'rose':
      return '#F48FB1';
    case 'white':
      return '#FFFFFF';
    case 'ink':
      return 'var(--theme-ink)';
    case 'muted':
      return 'var(--theme-ink-muted)';
    case 'accent':
    default:
      return 'var(--theme-accent)';
  }
}

export function ThemeEmblem({
  theme,
  className = 'h-5 w-5',
}: {
  theme?: Partial<BoothTheme> | null;
  className?: string;
}) {
  const style = resolveThemeStyle(theme);
  const Icon = STYLE_EMBLEMS[style] || Camera;
  return <Icon className={className} aria-hidden="true" />;
}

export function ThemeBackdrop({theme, muted = false}: ThemeBackdropProps) {
  const style = resolveThemeStyle(theme);
  const config = STYLE_CONFIG[style];

  if (!config) {
    return null;
  }

  const motifs = buildMotifs(style, config.count);
  const layerOpacity = muted ? config.baseOpacity * 0.45 : config.baseOpacity;

  return (
    <div
      className="no-print pointer-events-none fixed inset-0 z-0 overflow-hidden select-none"
      aria-hidden="true"
    >
      {/* Subtle decorative corner stripe accents for signature themes */}
      {style === 'christmas' && (
        <div
          className="absolute inset-x-0 top-0 h-1.5 opacity-85"
          style={{
            backgroundImage:
              'repeating-linear-gradient(135deg, #B91C2E 0px, #B91C2E 12px, #FFFFFF 12px, #FFFFFF 22px, #1F5B42 22px, #1F5B42 32px)',
          }}
        />
      )}

      {style === 'pixel' && (
        <div
          className="absolute inset-x-0 top-0 h-1.5"
          style={{
            backgroundImage:
              'linear-gradient(90deg, var(--theme-accent) 0 12px, transparent 12px 18px)',
            backgroundSize: '18px 6px',
            opacity: muted ? 0.35 : 0.75,
          }}
        />
      )}

      {style === 'cutesy' && (
        <div
          className="absolute inset-x-0 top-0 h-2 opacity-60"
          style={{
            backgroundImage:
              'radial-gradient(circle at 8px 0, var(--theme-accent) 4px, transparent 5px)',
            backgroundSize: '20px 8px',
          }}
        />
      )}

      {style === 'gala' && (
        <div
          className="absolute inset-x-0 top-0 h-[2px] opacity-80"
          style={{
            background:
              'linear-gradient(90deg, transparent 0%, #D4A843 25%, #F8E5A2 50%, #D4A843 75%, transparent 100%)',
          }}
        />
      )}

      {style === 'neon' && (
        <div
          className="absolute inset-x-0 top-0 h-[2px]"
          style={{
            background:
              'linear-gradient(90deg, transparent 0%, var(--theme-accent) 30%, #38BDF8 70%, transparent 100%)',
            boxShadow: '0 0 14px var(--theme-accent)',
          }}
        />
      )}

      {style === 'spooky' && (
        <div
          className="absolute inset-x-0 top-0 h-1.5 opacity-80"
          style={{
            background:
              'linear-gradient(90deg, #4C1D95 0%, #F06A1A 50%, #4C1D95 100%)',
          }}
        />
      )}

      {/* Drifting pixel squares for arcade pixel themes */}
      {config.pixelBlocks &&
        [
          {left: '7%', top: '26%', size: 10, delay: '0s'},
          {left: '91%', top: '34%', size: 12, delay: '-1.5s'},
          {left: '16%', top: '86%', size: 8, delay: '-2.8s'},
          {left: '86%', top: '82%', size: 10, delay: '-0.8s'},
          {left: '48%', top: '94%', size: 8, delay: '-3.4s'},
        ].map((blk, idx) => (
          <span
            key={`px-${idx}`}
            className="theme-anim-pixel absolute border border-[var(--theme-ink)]/30"
            style={{
              left: blk.left,
              top: blk.top,
              width: blk.size,
              height: blk.size,
              backgroundColor: idx % 2 === 0 ? 'var(--theme-accent)' : '#F59E0B',
              opacity: layerOpacity * 1.1,
              animationDuration: '3.6s',
              animationDelay: blk.delay,
            }}
          />
        ))}

      {/* Animated theme icons */}
      {motifs.map((motif) => {
        const Icon = config.icons[motif.iconIndex % config.icons.length];
        return (
          <span
            key={motif.id}
            className={`${config.animationClass} absolute`}
            style={{
              left: motif.left,
              top: motif.top,
              color: getMotifColor(motif.color),
              opacity: layerOpacity * motif.opacity,
              animationDuration: motif.duration,
              animationDelay: motif.delay,
              transform: `rotate(${motif.rotation}deg)`,
            }}
          >
            <Icon
              style={{
                width: motif.size,
                height: motif.size,
              }}
              strokeWidth={style === 'pixel' ? 2.4 : 1.75}
            />
          </span>
        );
      })}
    </div>
  );
}
