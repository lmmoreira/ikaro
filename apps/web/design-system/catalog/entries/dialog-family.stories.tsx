import { useState } from 'react';
import type { Decorator, Meta, StoryObj } from '@storybook/nextjs-vite';
import { DiscardChangesDialog } from '@/shared/components/DiscardChangesDialog';
import { BookingActionSheetShell } from '@/features/booking/components/dashboard/bookings/sheets/BookingActionSheetShell';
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

// `motion="sheet"`: a panel that rises from the bottom edge on a phone and slides back down. The
// shells' "Mais" sheet and the booking action sheets are this, with their own layout classes.
export const SheetOpen: Story = {
  render: () => (
    <Dialog open>
      <DialogContent
        motion="sheet"
        className="inset-x-0 bottom-0 top-auto w-full max-w-none translate-x-0 translate-y-0 rounded-b-none"
      >
        <DialogHeader>
          <DialogTitle>Mais opções</DialogTitle>
          <DialogDescription>Um painel que sobe da borda inferior no celular.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">Fechar</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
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

// The booking action sheets: the real shell, kept rendered with `open` driven by state, so the panel
// slides out when it closes (a parent that unmounted it would cut the exit).
export const BookingActionSheetFromState: Story = {
  render: function Render() {
    const [open, setOpen] = useState(false);
    return (
      <>
        <Button onClick={() => setOpen(true)}>Recusar solicitação</Button>
        <BookingActionSheetShell
          open={open}
          title="Recusar solicitação"
          description="O cliente é avisado da recusa."
          onClose={() => setOpen(false)}
          onSubmit={(event) => event.preventDefault()}
          cancelLabel="Voltar"
          submitLabel="Recusar"
          error={null}
        >
          <p className="text-sm text-muted-foreground">Conteúdo do painel de ação.</p>
        </BookingActionSheetShell>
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
