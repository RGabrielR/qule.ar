import { useEffect, useState } from "react";

/** Redibuja cada minuto para que "hace 5 min" no quede congelado mientras una pantalla sigue abierta. */
export function useMinuteTick() {
  const [, setTick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setTick((value) => value + 1), 60_000);
    return () => window.clearInterval(timer);
  }, []);
}
