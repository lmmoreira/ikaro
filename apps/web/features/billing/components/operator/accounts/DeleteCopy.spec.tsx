// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { axe } from 'jest-axe';
import { describe, expect, it } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import { makeOperatorAccount } from '../../../test/operator-test-data';
import { DeleteCopy } from './DeleteCopy';

describe('DeleteCopy', () => {
  it('names the account, what is erased, what is kept and the released address', () => {
    renderWithIntl(
      <DeleteCopy account={makeOperatorAccount({ name: 'Lava Rápido', slug: 'lava' })} />,
    );
    expect(screen.getByText('Excluir esta conta?')).toBeInTheDocument();
    expect(screen.getByText('Lava Rápido · @lava')).toBeInTheDocument();
    expect(screen.getByText('Será apagado')).toBeInTheDocument();
    expect(screen.getByText('Será mantido')).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(6);
    expect(screen.getByText(/O endereço @lava fica livre/)).toBeInTheDocument();
  });

  it('falls back to the address when the account has no name', () => {
    renderWithIntl(<DeleteCopy account={makeOperatorAccount({ name: null, slug: 'lava' })} />);
    expect(screen.getByText('lava · @lava')).toBeInTheDocument();
  });

  it('shows no address line when the slug is gone', () => {
    renderWithIntl(
      <DeleteCopy account={makeOperatorAccount({ name: 'Lava Rápido', slug: null })} />,
    );
    expect(screen.getByText('Lava Rápido')).toBeInTheDocument();
    expect(screen.queryByText(/·/)).not.toBeInTheDocument();
  });

  it('has no axe violations', async () => {
    const { container } = renderWithIntl(<DeleteCopy account={makeOperatorAccount()} />);
    expect(await axe(container)).toHaveNoViolations();
  });
});
