import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { FileDropzone } from '@/shared/components/ui/file-dropzone';
import { entry } from './file-dropzone.entry';

const meta = {
  title: 'Components/File dropzone',
  component: FileDropzone,
  parameters: { catalog: entry },
} satisfies Meta<typeof FileDropzone>;

export default meta;
// Every story renders its own markup, so none takes args (a component with a required prop
// cannot be typed against `typeof meta`).
type Story = StoryObj;

export const Empty: Story = {
  render: () => (
    <div data-catalog-frame="" className="max-w-sm">
      <FileDropzone title="Clique para adicionar uma imagem" accept="image/*" />
    </div>
  ),
};

export const WithHint: Story = {
  render: () => (
    <div data-catalog-frame="" className="max-w-sm">
      <FileDropzone
        title="Clique para adicionar uma imagem"
        hint="JPG, PNG ou WebP, até 5 MB"
        accept="image/*"
      />
    </div>
  ),
};

export const WithPreview: Story = {
  render: () => (
    <div data-catalog-frame="" className="max-w-sm">
      <FileDropzone
        title="Clique para trocar a imagem"
        preview={<span className="text-sm font-medium text-foreground">logo-casa47.png</span>}
        accept="image/*"
      />
    </div>
  ),
};

export const Invalid: Story = {
  render: () => (
    <div data-catalog-frame="" className="max-w-sm">
      <FileDropzone title="Clique para adicionar uma imagem" invalid accept="image/*" />
    </div>
  ),
};

export const Disabled: Story = {
  render: () => (
    <div data-catalog-frame="" className="max-w-sm">
      <FileDropzone title="Clique para adicionar uma imagem" disabled accept="image/*" />
    </div>
  ),
};
