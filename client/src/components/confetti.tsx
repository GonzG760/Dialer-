import { useEffect, useState } from "react";

const COLORS = ["#2563eb", "#22c55e", "#f59e0b", "#ef4444", "#a855f7"];
const PARTICLE_COUNT = 60;

interface Particle {
  id: number;
  left: number;
  top: number;
  color: string;
  delay: number;
  rotation: number;
}

export function useConfetti() {
  const [active, setActive] = useState(false);

  const fire = () => {
    setActive(true);
    setTimeout(() => setActive(false), 1100);
  };

  return { active, fire };
}

export function ConfettiOverlay({ active }: { active: boolean }) {
  const [particles, setParticles] = useState<Particle[]>([]);

  useEffect(() => {
    if (!active) {
      setParticles([]);
      return;
    }
    const p = Array.from({ length: PARTICLE_COUNT }, (_, i) => ({
      id: i,
      left: Math.random() * 100,
      top: -10 - Math.random() * 20,
      color: COLORS[Math.floor(Math.random() * COLORS.length)],
      delay: Math.random() * 120,
      rotation: Math.random() * 180,
    }));
    setParticles(p);
  }, [active]);

  if (!active || particles.length === 0) return null;

  return (
    <div className="fixed inset-0 pointer-events-none overflow-hidden z-[60]" data-testid="confetti-overlay">
      {particles.map((p) => (
        <i
          key={p.id}
          className="absolute w-[10px] h-[14px] rounded-[3px] opacity-95"
          style={{
            left: `${p.left}vw`,
            top: `${p.top}px`,
            background: p.color,
            animationDelay: `${p.delay}ms`,
            transform: `rotate(${p.rotation}deg)`,
            animation: "confetti-fall 900ms linear forwards",
          }}
        />
      ))}
      <style>{`
        @keyframes confetti-fall {
          from { transform: translateY(-20px) rotate(0deg); opacity: 1; }
          to { transform: translateY(110vh) rotate(320deg); opacity: 0; }
        }
      `}</style>
    </div>
  );
}
