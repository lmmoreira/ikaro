// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { AboutModuleData } from '@ikaro/types';
import { getPillOption, renderWithIntl } from '@/test-utils';
import { AboutConfigPanel } from './AboutConfigPanel';
import { writeModuleData } from './module-config-panel.types';
import { generateHotsiteImageSignedUrl } from '@/features/platform/api/tenant-settings';

vi.mock('@/features/platform/api/tenant-settings', () => ({
  generateHotsiteImageSignedUrl: vi.fn(),
  deleteHotsiteImage: vi.fn(),
}));

function makeFile(name: string, type: string): File {
  return new File(['fake-image-content'], name, { type });
}

const ABOUT: AboutModuleData = { title: 'Sobre nós', body: 'Texto', imagePosition: 'left' };

describe('AboutConfigPanel', () => {
  it('keeps the section presentation when a field changes', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    renderWithIntl(
      <AboutConfigPanel
        data={writeModuleData({ ...ABOUT, presentation: { surface: 'primary' } })}
        onChange={onChange}
      />,
    );

    await user.click(getPillOption('about-image-position', 'right'));

    expect(onChange).toHaveBeenLastCalledWith(
      writeModuleData({ ...ABOUT, imagePosition: 'right', presentation: { surface: 'primary' } }),
    );
  });

  it('renders current values', () => {
    renderWithIntl(<AboutConfigPanel data={writeModuleData(ABOUT)} onChange={vi.fn()} />);

    expect(screen.getByDisplayValue('Sobre nós')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Texto')).toBeInTheDocument();
  });

  it('editing the body textarea calls onChange with only that field updated', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    renderWithIntl(<AboutConfigPanel data={writeModuleData(ABOUT)} onChange={onChange} />);

    await user.type(screen.getByLabelText('Texto *'), 'X');

    expect(onChange).toHaveBeenLastCalledWith(writeModuleData({ ...ABOUT, body: 'TextoX' }));
  });

  it('changing the image position pill calls onChange with the new position', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    renderWithIntl(<AboutConfigPanel data={writeModuleData(ABOUT)} onChange={onChange} />);

    await user.click(getPillOption('about-image-position', 'right'));

    expect(onChange).toHaveBeenCalledWith(writeModuleData({ ...ABOUT, imagePosition: 'right' }));
  });

  it('editing title and eyebrow each update only their own field', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    renderWithIntl(<AboutConfigPanel data={writeModuleData(ABOUT)} onChange={onChange} />);

    await user.type(screen.getByLabelText('Título *'), 'X');
    expect(onChange).toHaveBeenLastCalledWith(writeModuleData({ ...ABOUT, title: 'Sobre nósX' }));

    await user.type(screen.getByLabelText('Texto de destaque (opcional)'), 'E');
    expect(onChange).toHaveBeenLastCalledWith(writeModuleData({ ...ABOUT, eyebrow: 'E' }));
  });

  it('uploading an image calls onChange with the resulting filePath', async () => {
    const user = userEvent.setup();
    vi.mocked(generateHotsiteImageSignedUrl).mockResolvedValue({
      signedUrl: 'https://storage.example.com/upload?sig=abc',
      filePath: 'tenants/tenant-1/hotsite/about/photo.png',
      expiresAt: '2026-06-15T12:00:00.000Z',
      requiredHeaders: { 'Content-Type': 'image/jpeg' },
    });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 200 }));
    const onChange = vi.fn();

    renderWithIntl(<AboutConfigPanel data={writeModuleData(ABOUT)} onChange={onChange} />);

    // The panel's own image field comes first; the section-appearance background field follows.
    await user.upload(
      screen.getAllByTestId('single-image-upload-input')[0],
      makeFile('photo.png', 'image/png'),
    );

    expect(onChange).toHaveBeenLastCalledWith(
      writeModuleData({ ...ABOUT, imageUrl: 'tenants/tenant-1/hotsite/about/photo.png' }),
    );
  });

  it('shows the split variant by default and switches to bleed', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    renderWithIntl(<AboutConfigPanel data={writeModuleData(ABOUT)} onChange={onChange} />);

    expect(getPillOption('about-variant', 'split')).toHaveAttribute('aria-checked', 'true');

    await user.click(getPillOption('about-variant', 'bleed'));

    expect(onChange).toHaveBeenLastCalledWith(writeModuleData({ ...ABOUT, variant: 'bleed' }));
  });
});
