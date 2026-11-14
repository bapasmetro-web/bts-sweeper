// Indonesian operator presets (MCC 510). Brand colors are fixed by spec.
export type OperatorKey = "telkomsel" | "indosat" | "xl" | "smartfren";

export type Operator = { key: OperatorKey; name: string; short: string; mncs: number[]; color: string };

export const MCC_INDONESIA = 510;

export const OPERATORS: Operator[] = [
  { key: "telkomsel", name: "Telkomsel", short: "TSEL", mncs: [10], color: "#E1142B" },
  { key: "indosat", name: "Indosat Ooredoo Hutchison", short: "IOH", mncs: [1, 21, 89], color: "#FFC400" },
  { key: "xl", name: "XLSmart", short: "XL", mncs: [11, 8], color: "#0055A5" },
  { key: "smartfren", name: "Smartfren", short: "SF", mncs: [9, 28], color: "#E6007E" },
];

export const UNKNOWN_COLOR = "#64748B";

export function operatorByMnc(mnc?: number | null): Operator | undefined {
  if (mnc == null) return undefined;
  return OPERATORS.find((o) => o.mncs.includes(mnc));
}

export function operatorByKey(key?: string | null): Operator | undefined {
  return OPERATORS.find((o) => o.key === key);
}

export function colorForMnc(mnc?: number | null): string {
  return operatorByMnc(mnc)?.color ?? UNKNOWN_COLOR;
}
