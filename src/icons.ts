/** SteinerDesign icons (Lucide, 1.75 stroke, currentColor), inlined as SVG markup. */
const files = import.meta.glob('./vendor/steinerdesign/assets/icons/*.svg', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const icons = new Map<string, string>();
for (const [path, svg] of Object.entries(files)) {
  const name = path.split('/').pop()!.replace(/\.svg$/, '');
  icons.set(
    name,
    svg
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/class="[^"]*"/, 'class="sd-icon" aria-hidden="true" focusable="false"')
      .replace(/stroke-width="2"/, 'stroke-width="1.75"')
      .trim(),
  );
}

export type IconName =
  | 'search'
  | 'x'
  | 'heart'
  | 'sliders-horizontal'
  | 'info'
  | 'sun'
  | 'moon'
  | 'external-link'
  | 'arrow-left'
  | 'chevron-up'
  | 'chevron-down'
  | 'circle-alert'
  | 'triangle-alert'
  | 'map-pin'
  | 'globe'
  | 'layout-grid'
  | 'clock';

export function icon(name: IconName): string {
  return icons.get(name) ?? '';
}
