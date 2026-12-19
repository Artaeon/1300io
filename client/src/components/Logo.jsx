/** The wordmark is outlined, so the logo does not depend on font loading. */
export default function Logo({ size = 34, variant = 'full', className = '' }) {
  return (
    <img
      src={variant === 'full' ? '/logo.svg' : '/mark.svg'}
      alt="1300.io"
      height={size}
      style={{ height: size, width: 'auto' }}
      className={'brand-logo ' + className}
    />
  );
}
