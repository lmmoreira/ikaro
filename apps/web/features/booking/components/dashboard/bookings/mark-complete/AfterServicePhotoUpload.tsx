'use client';

import { FileDropzone } from '@/shared/components/ui/file-dropzone';
import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { createAttachmentSignedUrl } from '@/features/booking/api/public';
import { uploadFileToSignedUrl } from '@/shared/lib/upload/upload-to-signed-url';
import { compressImage } from '@/shared/utils/compress-image';
import { Button } from '@/shared/components/ui/button';

interface AfterServicePhotoUploadProps {
  readonly slug: string;
  readonly label: string;
  readonly value: readonly string[];
  readonly onChange: (filePaths: string[]) => void;
  // Reports whether a chosen photo is still uploading: until it lands, `value` does not hold it yet.
  readonly onUploadingChange?: (uploading: boolean) => void;
}

type UploadStatus = 'uploading' | 'done' | 'error';

interface UploadItem {
  readonly id: string;
  readonly fileName: string;
  readonly previewUrl: string;
  readonly status: UploadStatus;
  readonly filePath?: string;
}

const INPUT_ID = 'after-service-photo-upload-input';

export function AfterServicePhotoUpload({
  slug,
  label,
  value,
  onChange,
  onUploadingChange,
}: AfterServicePhotoUploadProps): React.JSX.Element {
  const t = useTranslations('booking.photo');
  const [items, setItems] = useState<UploadItem[]>([]);
  const uploading = items.some((item) => item.status === 'uploading');

  useEffect(() => {
    onUploadingChange?.(uploading);
  }, [uploading, onUploadingChange]);

  async function uploadFile(file: File): Promise<string> {
    const compressed = await compressImage(file);
    return uploadFileToSignedUrl(compressed, (fileName, contentType) =>
      createAttachmentSignedUrl(slug, fileName, contentType),
    );
  }

  function statusLabel(status: UploadStatus): string {
    if (status === 'uploading') return t('uploading');
    if (status === 'done') return t('uploaded');
    return t('uploadError');
  }

  async function handleFilesSelected(event: React.ChangeEvent<HTMLInputElement>): Promise<void> {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';

    let filePaths = [...value];
    for (const file of files) {
      const id = `${file.name}-${crypto.randomUUID()}`;
      const previewUrl = URL.createObjectURL(file);
      setItems((current) => [
        ...current,
        { id, fileName: file.name, previewUrl, status: 'uploading' },
      ]);

      try {
        const filePath = await uploadFile(file);
        filePaths = [...filePaths, filePath];
        onChange(filePaths);
        setItems((current) =>
          current.map((item) => (item.id === id ? { ...item, status: 'done', filePath } : item)),
        );
      } catch {
        setItems((current) =>
          current.map((item) => (item.id === id ? { ...item, status: 'error' } : item)),
        );
      }
    }
  }

  function handleRemove(id: string): void {
    const item = items.find((current) => current.id === id);
    setItems((current) => current.filter((currentItem) => currentItem.id !== id));
    if (!item) return;

    URL.revokeObjectURL(item.previewUrl);
    if (item.filePath) {
      onChange(value.filter((filePath) => filePath !== item.filePath));
    }
  }

  return (
    <div className="space-y-3">
      <p className="text-sm font-semibold text-gray-900">{label}</p>

      <FileDropzone
        id={INPUT_ID}
        multiple
        aria-label={label}
        onChange={handleFilesSelected}
        title={t('clickToAdd')}
        hint={t('formatHint')}
      />

      {items.length > 0 && (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {items.map((item) => (
            <li key={item.id}>
              {/* eslint-disable-next-line @next/next/no-img-element -- local file previews use browser object URLs before upload */}
              <img
                src={item.previewUrl}
                alt={item.fileName}
                className="aspect-square w-full rounded-xl border border-gray-200 object-cover"
              />
              {item.status === 'error' ? (
                <div className="mt-1 flex items-center gap-1">
                  <svg
                    width="10"
                    height="10"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="shrink-0 text-red-600"
                    aria-hidden="true"
                  >
                    <circle cx="12" cy="12" r="10" />
                    <line x1="12" y1="8" x2="12" y2="12" />
                    <line x1="12" y1="16" x2="12.01" y2="16" />
                  </svg>
                  <p className="truncate text-xs font-medium text-red-600">
                    {statusLabel(item.status)}
                  </p>
                </div>
              ) : (
                <p className="mt-1 truncate text-xs text-gray-600">{statusLabel(item.status)}</p>
              )}
              {(item.status === 'done' || item.status === 'error') && (
                <Button
                  type="button"
                  onClick={() => handleRemove(item.id)}
                  variant="link"
                  size="inline"
                  className="text-xs"
                >
                  {t('remove')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
