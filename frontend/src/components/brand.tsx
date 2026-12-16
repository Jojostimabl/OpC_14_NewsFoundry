import Image from "next/image";

export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <span className={compact ? "brand brand-compact" : "brand"}>
      <Image src={compact ? "/newsfoundry/wordmark-chat.svg" : "/newsfoundry/wordmark.svg"}
        width={compact ? 124 : 169} height={compact ? 13 : 17} alt="NewsFoundry" unoptimized />
      <Image src={compact ? "/newsfoundry/brand-robot-chat.svg" : "/newsfoundry/brand-robot.svg"}
        width={compact ? 14 : 20} height={compact ? 12 : 16} alt="" unoptimized />
    </span>
  );
}
