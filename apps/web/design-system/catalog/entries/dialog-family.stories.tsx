import { useState } from 'react';
import type { Decorator, Meta, StoryObj } from '@storybook/nextjs-vite';
import { DiscardChangesDialog } from '@/shared/components/DiscardChangesDialog';
import { UnsavedChangesDialog } from '@/shared/components/UnsavedChangesDialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/shared/components/ui/alert-dialog';
import { Button } from '@/shared/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/shared/components/ui/dialog';
import {
  NavigationGuardProvider,
  useNavigationGuardRegistry,
} from '@/shared/lib/unsaved-changes/navigation-guard-context';
import { ShellNavigationGuardDialog } from '@/shells/dashboard/components/ShellNavigationGuardDialog';
import { entry } from './dialog-family.entry';

const withFrame: Decorator = (Story) => (
  <div data-catalog-frame="" className="p-4">
    <Story />
  </div>
);

const meta: Meta = {
  title: 'Components/Dialog family',
  parameters: { catalog: entry, layout: 'fullscreen' },
  decorators: [withFrame],
};

export default meta;
type Story = StoryObj<typeof meta>;

function DialogBody({ children }: { readonly children?: React.ReactNode }): React.JSX.Element {
  return (
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Detalhes da reserva</DialogTitle>
        <DialogDescription>Confira as informações antes de continuar.</DialogDescription>
      </DialogHeader>
      {children}
      <DialogFooter>
        <DialogClose asChild>
          <Button variant="outline">Fechar</Button>
        </DialogClose>
      </DialogFooter>
    </DialogContent>
  );
}

export const DialogOpen: Story = {
  render: () => (
    <Dialog open>
      <DialogBody />
    </Dialog>
  ),
};

export const DialogFromTrigger: Story = {
  render: () => (
    <Dialog>
      <DialogTrigger asChild>
        <Button>Abrir detalhes</Button>
      </DialogTrigger>
      <DialogBody />
    </Dialog>
  ),
};

// A dialog opened by state, not by a Radix trigger: focus must still return to the button.
export const DialogFromState: Story = {
  render: function Render() {
    const [open, setOpen] = useState(false);
    return (
      <>
        <Button onClick={() => setOpen(true)}>Abrir detalhes</Button>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogBody />
        </Dialog>
      </>
    );
  },
};

function ConfirmBody(): React.JSX.Element {
  return (
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>Cancelar reserva?</AlertDialogTitle>
        <AlertDialogDescription>
          A reserva será cancelada e o horário liberado.
        </AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel>Voltar</AlertDialogCancel>
        <AlertDialogAction>Cancelar reserva</AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  );
}

export const AlertDialogOpen: Story = {
  render: () => (
    <AlertDialog open>
      <ConfirmBody />
    </AlertDialog>
  ),
};

export const AlertDialogFromTrigger: Story = {
  render: () => (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="destructive-outline">Cancelar reserva</Button>
      </AlertDialogTrigger>
      <ConfirmBody />
    </AlertDialog>
  ),
};

export const DiscardChanges: Story = {
  render: () => (
    <DiscardChangesDialog
      open
      title="Descartar alterações?"
      description="Você tem alterações não salvas neste serviço."
      keepEditingLabel="Continuar editando"
      discardLabel="Descartar"
      onConfirmDiscard={() => undefined}
      onCancel={() => undefined}
    />
  ),
};

export const UnsavedChanges: Story = {
  render: () => (
    <UnsavedChangesDialog
      guard={{
        discardConfirmOpen: true,
        closeDiscardConfirm: () => undefined,
        handleConfirmDiscard: () => undefined,
      }}
      description="Você tem alterações não salvas neste recurso."
    />
  ),
};

function ShellGuardDemo(): React.JSX.Element {
  const registry = useNavigationGuardRegistry();
  return (
    <>
      <Button variant="outline" onClick={() => registry?.intercept('/dashboard/settings')}>
        Ir para Configurações
      </Button>
      <ShellNavigationGuardDialog
        isDirty
        description="Você tem alterações não salvas nas configurações."
      />
    </>
  );
}

// The sidebar click is simulated: the button asks the page's registered interceptor, as the shell does.
export const ShellNavigationGuard: Story = {
  render: () => (
    <NavigationGuardProvider>
      <ShellGuardDemo />
    </NavigationGuardProvider>
  ),
};
