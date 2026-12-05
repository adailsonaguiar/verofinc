export type ParseBalanceResult =
  | { ok: true; cents: number; reais: number }
  | { ok: false; error: string };

/**
 * Accepts a plain decimal using comma or dot, with at most two decimals and no
 * thousands separators. Returns cents so the request never carries a float that
 * rounds silently.
 */
export const parseBalanceInput = (raw: string): ParseBalanceResult => {
  const value = raw.trim();
  if (!value) return { ok: false, error: 'Informe o novo saldo.' };

  const normalized = value.replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) {
    return {
      ok: false,
      error:
        'Use apenas números, com até duas casas decimais. Não use separador de milhar.',
    };
  }

  const reais = Number(normalized);
  if (!Number.isFinite(reais)) {
    return { ok: false, error: 'Informe um valor válido.' };
  }

  const cents = Math.round(reais * 100);
  if (!Number.isSafeInteger(cents)) {
    return { ok: false, error: 'O valor informado é grande demais.' };
  }

  return { ok: true, cents, reais };
};
