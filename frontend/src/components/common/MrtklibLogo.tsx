import logo from '../../assets/mrtklib-logo.svg?raw';

/** The MRTKLIB logo in the current text colour (inline SVG, so `currentColor` works). */
export function MrtklibLogo({ size }: { size: number }) {
  return (
    <span
      style={{ display: 'block', width: size, height: size, flexShrink: 0 }}
      dangerouslySetInnerHTML={{ __html: logo }}
    />
  );
}
