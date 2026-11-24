type WethakMarkProps = {
  size?: number;
  tone?: "light" | "dark" | "mono";
  concept?: "knot" | "waw" | "seal";
  className?: string;
};

export function WethakMark({
  size = 32,
  tone = "light",
  concept = "knot",
  className,
}: WethakMarkProps) {
  const emerald =
    tone === "dark" ? "#10B981" : tone === "mono" ? "currentColor" : "#0B6E4F";
  const obsidian =
    tone === "dark" ? "#FFFFFF" : tone === "mono" ? "currentColor" : "#0B132B";
  const brass =
    tone === "dark" ? "#F59E0B" : tone === "mono" ? "currentColor" : "#D97706";

  if (concept === "waw") {
    return (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 256 256"
        width={size}
        height={size}
        className={className}
        aria-hidden="true"
        focusable="false"
      >
        <path
          fill={emerald}
          fillRule="evenodd"
          d="M 24 112 V 172 A 60 60 0 0 0 128 212.79 A 60 60 0 0 0 232 172 V 76 A 52 52 0 1 0 200 124 V 172 A 28 28 0 0 1 144 172 V 144 A 16 16 0 0 0 112 144 V 172 A 28 28 0 0 1 56 172 V 112 A 16 16 0 0 0 24 112 Z M 180 56 A 20 20 0 1 0 180 96 A 20 20 0 1 0 180 56 Z"
        />
        <circle cx="40" cy="52" r="16" fill={brass} />
      </svg>
    );
  }

  if (concept === "seal") {
    return (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 256 256"
        width={size}
        height={size}
        className={className}
        aria-hidden="true"
        focusable="false"
      >
        <path
          fill={emerald}
          d="M 72 24 H 96 L 128 56 L 160 24 H 184 L 232 72 V 116 L 172 176 L 128 132 L 84 176 L 24 116 V 72 Z"
        />
        <path fill={brass} d="M 112 24 H 144 L 128 40 Z" />
        <path
          fill={obsidian}
          d="M 24 148 L 84 208 L 128 164 L 172 208 L 232 148 V 184 L 184 232 H 72 L 24 184 Z"
        />
      </svg>
    );
  }

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 256 256"
      width={size}
      height={size}
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <path
        fill={emerald}
        d="M 24 40 H 64 V 156 L 84 176 L 140 120 L 168 148 L 84 232 L 24 172 Z"
      />
      <path
        fill={obsidian}
        d="M 192 40 H 232 V 172 L 172 232 L 144 204 L 192 156 Z"
      />
      <path fill={brass} d="M 128 24 L 164 60 L 128 96 L 92 60 Z" />
    </svg>
  );
}

type WethakLockupProps = {
  height?: number;
  tone?: "light" | "dark";
  showArabicTag?: boolean;
  className?: string;
};

export function WethakLockup({
  height = 32,
  tone = "light",
  showArabicTag = true,
  className = "",
}: WethakLockupProps) {
  const wordColor = tone === "dark" ? "#FFFFFF" : "#0B132B";

  return (
    <span
      className={`wethak-lockup ${className}`.trim()}
      translate="no"
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: Math.max(8, Math.round(height * 0.28)),
      }}
    >
      <WethakMark size={height} tone={tone} />
      <span
        style={{
          fontFamily: '"Plus Jakarta Sans", "Cairo", sans-serif',
          fontWeight: 800,
          fontSize: Math.round(height * 0.72),
          letterSpacing: "-0.03em",
          lineHeight: 1,
          color: wordColor,
        }}
        aria-label="Wethaq"
      >
        Wethaq
      </span>
      {showArabicTag && (
        <span
          className={`wethak-arabic-pill ${
            tone === "dark" ? "wethak-arabic-pill--dark" : ""
          }`}
          lang="ar"
        >
          وِثَاق
        </span>
      )}
    </span>
  );
}
