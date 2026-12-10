import { isValidCnpj, isValidCpf } from './tax-id-check-digits';

describe('isValidCpf', () => {
  it.each(['52998224725', '11144477735'])('accepts %s', (cpf) => {
    expect(isValidCpf(cpf)).toBe(true);
  });

  it.each([
    ['a wrong check digit', '52998224726'],
    ['all the same digit', '11111111111'],
    ['too short', '5299822472'],
    ['too long', '529982247250'],
    ['punctuation (the stored form has none)', '529.982.247-25'],
    ['letters', '5299822472A'],
  ])('refuses %s', (_name, cpf) => {
    expect(isValidCpf(cpf)).toBe(false);
  });
});

describe('isValidCnpj', () => {
  it.each(['11222333000181', '12ABC34501DE35'])('accepts %s', (cnpj) => {
    expect(isValidCnpj(cnpj)).toBe(true);
  });

  it.each([
    ['a wrong check digit', '11222333000182'],
    ['all the same character', '00000000000000'],
    ['too short', '1122233300018'],
    ['lower case (the stored form is upper case)', '12abc34501de35'],
    ['letters in the check digits', '112223330001AB'],
    ['punctuation', '11.222.333/0001-81'],
  ])('refuses %s', (_name, cnpj) => {
    expect(isValidCnpj(cnpj)).toBe(false);
  });
});
