import { SnookerRef } from "./SnookerRef.js";
import type { Ref } from "./Ref.js";

const REGISTRY: Record<string, new () => Ref> = {
  "std-sno": SnookerRef,
};

const instances: Record<string, Ref> = Object.create(null);

export function getRefInstance(refId: string): Ref {
  const cached = instances[refId];
  if (cached !== undefined) return cached;
  const Cls = REGISTRY[refId];
  if (Cls === undefined) throw new Error(`Ref not found: "${refId}"`);
  const instance = new Cls();
  instances[refId] = instance;
  return instance;
}
