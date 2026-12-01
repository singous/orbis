import { cn, type ClassValue } from "cn";

type StateClassName<State> = string | ((state: State) => string | undefined);

export function mergeStateClassName<State>(defaults: ClassValue, className?: StateClassName<State>): StateClassName<State> {
  if (typeof className === "function") return state => cn(defaults, className(state));
  return cn(defaults, className);
}
