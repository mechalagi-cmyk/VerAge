type LogoProps = {
  size?: number;
  withText?: boolean;
  className?: string;
};

export default function Logo({ size = 36, withText = false, className = "" }: LogoProps) {
  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      <span
        aria-label="VerAge"
        style={{ width: size, height: size, fontSize: size * 0.55 }}
        className="grid shrink-0 place-items-center rounded-xl bg-[#B68A45] font-extrabold text-white"
      >
        V
      </span>
      {withText && (
        <span
          className="text-xl font-medium tracking-tight text-white"
          style={{ fontFamily: '"Cormorant Garamond", serif' }}
        >
          VerAge
        </span>
      )}
    </span>
  );
}
