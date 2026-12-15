// @vitest-environment jsdom
import { renderWithIntl } from '@/test-utils';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createAttachmentSignedUrl,
  createGuestAttachmentSignedUrl,
} from '@/features/booking/api/public';
import { compressImage } from '@/shared/utils/compress-image';
import { PhotoUpload } from './PhotoUpload';

vi.mock('@/features/booking/api/public', () => ({
  createAttachmentSignedUrl: vi.fn(),
  createGuestAttachmentSignedUrl: vi.fn(),
}));

vi.mock('@/shared/utils/compress-image', () => ({
  compressImage: vi.fn((file: File) => Promise.resolve(file)),
}));

function makeFile(name: string, type: string): File {
  return new File(['fake-image-content'], name, { type });
}

describe('PhotoUpload', () => {
  let fetchSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    fetchSpy = vi.spyOn(globalThis, 'fetch');
  });

  afterEach(() => {
    fetchSpy.mockRestore();
    vi.mocked(createAttachmentSignedUrl).mockReset();
    vi.mocked(createGuestAttachmentSignedUrl).mockReset();
    vi.mocked(compressImage).mockReset();
    vi.mocked(compressImage).mockImplementation((file: File) => Promise.resolve(file));
  });

  it('renders the file input with a pt-BR label', () => {
    renderWithIntl(<PhotoUpload slug="lavacar-beloauto" value={[]} onChange={vi.fn()} />);

    expect(screen.getByLabelText('Fotos do veículo (opcional)')).toBeInTheDocument();
  });

  it('renders the clickable upload box with pt-BR helper text', () => {
    renderWithIntl(<PhotoUpload slug="lavacar-beloauto" value={[]} onChange={vi.fn()} />);

    expect(screen.getByText('Clique para adicionar fotos')).toBeInTheDocument();
    expect(screen.getByText('JPG ou PNG')).toBeInTheDocument();
  });

  it('uploads a selected photo, shows a thumbnail preview and calls onChange with the resulting filePath', async () => {
    const user = userEvent.setup();
    vi.mocked(createAttachmentSignedUrl).mockResolvedValue({
      signedUrl: 'https://storage.example.com/upload?sig=abc',
      filePath: 'tenants/tenant-1/uploads/photo.jpg',
      expiresAt: '2026-06-15T12:00:00.000Z',
      requiredHeaders: { 'Content-Type': 'image/jpeg' },
    });
    fetchSpy.mockResolvedValue(new Response(null, { status: 200 }));
    const onChange = vi.fn();

    renderWithIntl(<PhotoUpload slug="lavacar-beloauto" value={[]} onChange={onChange} />);

    await user.upload(
      screen.getByLabelText('Fotos do veículo (opcional)'),
      makeFile('photo.jpg', 'image/jpeg'),
    );

    expect(await screen.findByText('Enviada')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'photo.jpg' })).toHaveAttribute(
      'src',
      expect.stringContaining('blob:'),
    );
    expect(onChange).toHaveBeenCalledWith(['tenants/tenant-1/uploads/photo.jpg']);
    expect(fetchSpy).toHaveBeenCalledWith('https://storage.example.com/upload?sig=abc', {
      method: 'PUT',
      headers: { 'Content-Type': 'image/jpeg' },
      body: expect.any(File),
      signal: expect.any(AbortSignal),
    });
  });

  it('uploads the compressed file returned by compressImage, not the original selection', async () => {
    const user = userEvent.setup();
    const compressedFile = makeFile('photo.webp', 'image/webp');
    vi.mocked(compressImage).mockResolvedValue(compressedFile);
    vi.mocked(createAttachmentSignedUrl).mockResolvedValue({
      signedUrl: 'https://storage.example.com/upload?sig=abc',
      filePath: 'tenants/tenant-1/uploads/photo.webp',
      expiresAt: '2026-06-15T12:00:00.000Z',
      requiredHeaders: { 'Content-Type': 'image/webp' },
    });
    fetchSpy.mockResolvedValue(new Response(null, { status: 200 }));

    renderWithIntl(<PhotoUpload slug="lavacar-beloauto" value={[]} onChange={vi.fn()} />);

    await user.upload(
      screen.getByLabelText('Fotos do veículo (opcional)'),
      makeFile('photo.jpg', 'image/jpeg'),
    );

    expect(await screen.findByText('Enviada')).toBeInTheDocument();
    expect(createAttachmentSignedUrl).toHaveBeenCalledWith(
      'lavacar-beloauto',
      'photo.webp',
      'image/webp',
    );
    expect(fetchSpy).toHaveBeenCalledWith('https://storage.example.com/upload?sig=abc', {
      method: 'PUT',
      headers: { 'Content-Type': 'image/webp' },
      body: expect.any(File),
      signal: expect.any(AbortSignal),
    });
  });

  it('removes the thumbnail and calls onChange without the removed filePath', async () => {
    const user = userEvent.setup();
    vi.mocked(createAttachmentSignedUrl).mockResolvedValue({
      signedUrl: 'https://storage.example.com/upload?sig=abc',
      filePath: 'tenants/tenant-1/uploads/photo.jpg',
      expiresAt: '2026-06-15T12:00:00.000Z',
      requiredHeaders: { 'Content-Type': 'image/jpeg' },
    });
    fetchSpy.mockResolvedValue(new Response(null, { status: 200 }));
    const onChange = vi.fn();

    renderWithIntl(<PhotoUpload slug="lavacar-beloauto" value={[]} onChange={onChange} />);

    await user.upload(
      screen.getByLabelText('Fotos do veículo (opcional)'),
      makeFile('photo.jpg', 'image/jpeg'),
    );
    await screen.findByText('Enviada');

    await user.click(screen.getByRole('button', { name: 'Remover' }));

    expect(screen.queryByRole('img', { name: 'photo.jpg' })).not.toBeInTheDocument();
    expect(onChange).toHaveBeenLastCalledWith([]);
  });

  it('shows an error status when the PUT upload fails', async () => {
    const user = userEvent.setup();
    vi.mocked(createAttachmentSignedUrl).mockResolvedValue({
      signedUrl: 'https://storage.example.com/upload?sig=abc',
      filePath: 'tenants/tenant-1/uploads/photo.jpg',
      expiresAt: '2026-06-15T12:00:00.000Z',
      requiredHeaders: { 'Content-Type': 'image/jpeg' },
    });
    fetchSpy.mockResolvedValue(new Response(null, { status: 500 }));

    renderWithIntl(<PhotoUpload slug="lavacar-beloauto" value={[]} onChange={vi.fn()} />);

    await user.upload(
      screen.getByLabelText('Fotos do veículo (opcional)'),
      makeFile('photo.jpg', 'image/jpeg'),
    );

    expect(await screen.findByText('Erro ao enviar')).toBeInTheDocument();
  });

  it('shows a remove button on a failed upload so the user is not stuck', async () => {
    const user = userEvent.setup();
    fetchSpy.mockResolvedValue(new Response(null, { status: 500 }));
    vi.mocked(createAttachmentSignedUrl).mockResolvedValue({
      signedUrl: 'https://storage.example.com/upload?sig=abc',
      filePath: 'tenants/tenant-1/uploads/photo.jpg',
      expiresAt: '2026-06-15T12:00:00.000Z',
      requiredHeaders: { 'Content-Type': 'image/jpeg' },
    });

    renderWithIntl(<PhotoUpload slug="lavacar-beloauto" value={[]} onChange={vi.fn()} />);

    await user.upload(
      screen.getByLabelText('Fotos do veículo (opcional)'),
      makeFile('photo.jpg', 'image/jpeg'),
    );
    await screen.findByText('Erro ao enviar');

    await user.click(screen.getByRole('button', { name: 'Remover' }));

    expect(screen.queryByText('Erro ao enviar')).not.toBeInTheDocument();
  });

  it('shows an error status for unsupported file types without requesting a signed URL', async () => {
    const user = userEvent.setup();
    renderWithIntl(<PhotoUpload slug="lavacar-beloauto" value={[]} onChange={vi.fn()} />);

    await user.upload(
      screen.getByLabelText('Fotos do veículo (opcional)'),
      makeFile('photo.gif', 'image/gif'),
    );

    expect(await screen.findByText('Erro ao enviar')).toBeInTheDocument();
    expect(createAttachmentSignedUrl).not.toHaveBeenCalled();
  });

  describe('guest mode (guestToken)', () => {
    it('uploads via createGuestAttachmentSignedUrl instead of the slug-based call', async () => {
      const user = userEvent.setup();
      vi.mocked(createGuestAttachmentSignedUrl).mockResolvedValue({
        signedUrl: 'https://storage.example.com/upload?sig=abc',
        filePath: 'tmp/photo.jpg',
        expiresAt: '2026-06-15T12:00:00.000Z',
        requiredHeaders: { 'Content-Type': 'image/jpeg' },
      });
      fetchSpy.mockResolvedValue(new Response(null, { status: 200 }));
      const onChange = vi.fn();

      renderWithIntl(<PhotoUpload guestToken="signed.jwt.token" value={[]} onChange={onChange} />);

      await user.upload(
        screen.getByLabelText('Fotos do veículo (opcional)'),
        makeFile('photo.jpg', 'image/jpeg'),
      );

      expect(await screen.findByText('Enviada')).toBeInTheDocument();
      expect(createGuestAttachmentSignedUrl).toHaveBeenCalledWith(
        'signed.jwt.token',
        'photo.jpg',
        'image/jpeg',
      );
      expect(createAttachmentSignedUrl).not.toHaveBeenCalled();
      expect(onChange).toHaveBeenCalledWith(['tmp/photo.jpg']);
    });

    it('shows an error status when the guest upload fails', async () => {
      const user = userEvent.setup();
      vi.mocked(createGuestAttachmentSignedUrl).mockRejectedValue(new Error('401'));

      renderWithIntl(<PhotoUpload guestToken="signed.jwt.token" value={[]} onChange={vi.fn()} />);

      await user.upload(
        screen.getByLabelText('Fotos do veículo (opcional)'),
        makeFile('photo.jpg', 'image/jpeg'),
      );

      expect(await screen.findByText('Erro ao enviar')).toBeInTheDocument();
    });
  });
});
