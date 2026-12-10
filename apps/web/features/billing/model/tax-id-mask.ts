import { normalizeTaxId } from './identity-form';

// The live CPF / CNPJ mask of the signup form (UC-127). One input, no type select: the signup request
// carries no document type. Up to 11 digits it reads as a CPF (`000.000.000-00`); from the 12th
// character, or as soon as a letter is typed, it reads as a CNPJ (`00.000.000/0000-00`, letters
// allowed in the first twelve: the alphanumeric CNPJ). It draws the format only: the check digits are
// the backend value object's rule (one rule, one layer), exactly as Billing's identity form.
const CPF_TEMPLATE = '###.###.###-##';
const CNPJ_TEMPLATE = '##.###.###/####-##';
const MAX_CHARACTERS = 14;
const CPF_DIGITS = 11;

function applyTemplate(characters: string, template: string): string {
  let result = '';
  let index = 0;
  for (const slot of template) {
    if (index >= characters.length) break;
    if (slot === '#') {
      result += characters[index];
      index += 1;
    } else {
      result += slot;
    }
  }
  return result;
}

export function maskTaxId(raw: string): string {
  const characters = normalizeTaxId(raw).slice(0, MAX_CHARACTERS);
  const isCpf = characters.length <= CPF_DIGITS && /^\d*$/.test(characters);
  return applyTemplate(characters, isCpf ? CPF_TEMPLATE : CNPJ_TEMPLATE);
}
