import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { FieldFeedback } from '@/shared/components/ui/field-feedback';
import { Label } from '@/shared/components/ui/label';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/shared/components/ui/select';
import { entry } from './select.entry';

const meta = {
  title: 'Components/Select',
  component: Select,
  parameters: { catalog: entry },
} satisfies Meta<typeof Select>;

export default meta;
// Every story renders its own markup, so none takes args (a component with a required prop
// cannot be typed against `typeof meta`).
type Story = StoryObj;

function Items(): React.JSX.Element {
  return (
    <SelectContent>
      <SelectGroup>
        <SelectLabel>Dias úteis</SelectLabel>
        <SelectItem value="mon">Segunda</SelectItem>
        <SelectItem value="tue">Terça</SelectItem>
      </SelectGroup>
      <SelectSeparator />
      <SelectItem value="sat">Sábado</SelectItem>
    </SelectContent>
  );
}

export const Default: Story = {
  render: () => (
    <div data-catalog-frame="" className="grid max-w-sm gap-1.5">
      <Label htmlFor="select-default">Dia da semana</Label>
      <Select>
        <SelectTrigger id="select-default">
          <SelectValue placeholder="Escolher" />
        </SelectTrigger>
        <Items />
      </Select>
    </div>
  ),
};

export const Selected: Story = {
  render: () => (
    <div data-catalog-frame="" className="grid max-w-sm gap-1.5">
      <Label htmlFor="select-selected">Dia da semana</Label>
      <Select defaultValue="tue">
        <SelectTrigger id="select-selected">
          <SelectValue placeholder="Escolher" />
        </SelectTrigger>
        <Items />
      </Select>
    </div>
  ),
};

export const Open: Story = {
  render: () => (
    <div data-catalog-frame="" className="grid max-w-sm gap-1.5 pb-48">
      <Label htmlFor="select-open">Dia da semana</Label>
      <Select defaultOpen defaultValue="mon">
        <SelectTrigger id="select-open">
          <SelectValue placeholder="Escolher" />
        </SelectTrigger>
        <Items />
      </Select>
    </div>
  ),
};

export const Invalid: Story = {
  render: () => (
    <div data-catalog-frame="" className="grid max-w-sm gap-1.5">
      <Label htmlFor="select-invalid">Dia da semana</Label>
      <Select>
        <SelectTrigger id="select-invalid" aria-invalid aria-describedby="select-invalid-error">
          <SelectValue placeholder="Escolher" />
        </SelectTrigger>
        <Items />
      </Select>
      <FieldFeedback id="select-invalid-error">Escolha um dia.</FieldFeedback>
    </div>
  ),
};

export const Disabled: Story = {
  render: () => (
    <div data-catalog-frame="" className="grid max-w-sm gap-1.5">
      <Label htmlFor="select-disabled">Dia da semana</Label>
      <Select defaultValue="mon" disabled>
        <SelectTrigger id="select-disabled">
          <SelectValue placeholder="Escolher" />
        </SelectTrigger>
        <Items />
      </Select>
    </div>
  ),
};
