import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: 'class',
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
    './src/modules/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        // Precision Architectural Workbench palette (Linear × Heptabase × Figma)
        wk: {
          nav: '#0F1117',
          canvas: '#ECEEF2',
          grid: '#D4D8E0',
          surface: '#FFFFFF',
          subtle: '#F8FAFC',
          border: '#E4E4E7',
          line: '#E2E8F0',
          divider: '#F1F5F9',
          ink: '#0F172A',
          body: '#334155',
          muted: '#64748B',
          charcoal: '#18181B',
          'charcoal-hover': '#27272A',
          crimson: '#B91C1C',
          'crimson-soft': '#FEF2F2',
          emerald: '#047857',
          'emerald-soft': '#ECFDF5',
          indigo: '#1D4ED8',
          'indigo-soft': '#EFF6FF',
        },
        // Preserved semantic tokens for reused experience-notes pages (/reply, /notes, /invite)
        wb: {
          canvas: '#F2F3F0',
          card: '#FFFFFF',
          line: '#DFDFDA',
          paper: '#F6F6F3',
          brand: {
            DEFAULT: '#0A58CA',
            deep: '#084298',
            tint: '#EEF4FC',
          },
          noise: {
            DEFAULT: '#F7F7F5',
            title: '#52525B',
            meta: '#71717A',
          },
          amber: {
            DEFAULT: '#B45309',
            tint: '#FEF7EC',
          },
          rose: {
            DEFAULT: '#BE123C',
            tint: '#FDF2F4',
          },
          ok: {
            DEFAULT: '#047857',
            tint: '#ECFDF5',
          },
          ink: '#18181B',
          body: '#3F3F46',
          meta: '#71717A',
        },
      },
      boxShadow: {
        'wb-card': '0 1px 2px rgba(15, 23, 42, 0.04)',
        'wk-card':
          '0 1px 3px rgba(15, 23, 42, 0.05), 0 6px 16px rgba(15, 23, 42, 0.04)',
        'wk-card-hover':
          '0 2px 6px rgba(15, 23, 42, 0.07), 0 10px 24px rgba(15, 23, 42, 0.06)',
        'wk-selected':
          '0 0 0 4px rgba(24, 24, 27, 0.08), 0 6px 18px rgba(15, 23, 42, 0.08)',
        'wk-selected-dark':
          '0 0 0 4px rgba(248, 250, 252, 0.12), 0 10px 26px rgba(0, 0, 0, 0.5)',
        'wk-drawer': '-8px 0 24px rgba(15, 23, 42, 0.06)',
        'wk-dock':
          '0 8px 28px rgba(15, 23, 42, 0.08), 0 1px 3px rgba(15, 23, 42, 0.04)',
        'wk-panel':
          '0 18px 48px -12px rgba(15, 23, 42, 0.16), 0 2px 6px rgba(15, 23, 42, 0.06)',
      },
      fontFamily: {
        sans: [
          'var(--font-inter)',
          'Inter',
          '-apple-system',
          'BlinkMacSystemFont',
          '"PingFang SC"',
          '"Microsoft YaHei"',
          'sans-serif',
        ],
        mono: [
          'var(--font-jetbrains-mono)',
          '"JetBrains Mono"',
          'ui-monospace',
          'SFMono-Regular',
          'Menlo',
          'Monaco',
          'Consolas',
          'monospace',
        ],
      },
    },
  },
  plugins: [],
};

export default config;
