import { StaffBuilder } from '../../../../test/builders/staff';
import { InMemoryDomainEventPublisher } from '../../../../test/infrastructure/in-memory-domain-event-publisher';
import { InMemoryEventBus } from '../../../../test/infrastructure/in-memory-event-bus';
import { InMemoryTransactionManager } from '../../../../test/infrastructure/in-memory-transaction-manager';
import { InMemoryStaffRepository } from '../../../../test/repositories/staff/in-memory-staff.repository';
import { StaffInvited } from '../../domain/events/staff-invited.event';
import { EmailValidationError } from '../../../../shared/value-objects/email.vo';
import { ResendFirstManagerInvitationUseCase } from './resend-first-manager-invitation.use-case';
import { InMemoryTenantAdmittedTransaction } from '../../../../test/infrastructure/in-memory-tenant-admitted-transaction';

const TENANT_A = '10000000-0000-4000-8000-000000000001';
const TENANT_B = '10000000-0000-4000-8000-000000000002';
const EMAIL = 'dona@lavacar.com.br';
const CORRELATION_ID = 'corr-resend-test';

const input = (overrides: Partial<{ tenantId: string; email: string }> = {}) => ({
  tenantId: TENANT_A,
  email: EMAIL,
  correlationId: CORRELATION_ID,
  ...overrides,
});

describe('ResendFirstManagerInvitationUseCase', () => {
  let repo: InMemoryStaffRepository;
  let eventBus: InMemoryEventBus;
  let txManager: InMemoryTransactionManager;
  let eventPublisher: InMemoryDomainEventPublisher;
  let useCase: ResendFirstManagerInvitationUseCase;

  const pendingFirstManager = (tenantId = TENANT_A) =>
    new StaffBuilder()
      .withTenantId(tenantId)
      .withEmail(EMAIL)
      .withProvisionedFirstManager()
      .build();

  beforeEach(() => {
    eventBus = new InMemoryEventBus();
    repo = new InMemoryStaffRepository(eventBus);
    txManager = new InMemoryTransactionManager();
    eventPublisher = new InMemoryDomainEventPublisher(eventBus);
    useCase = new ResendFirstManagerInvitationUseCase(
      repo,
      new InMemoryTenantAdmittedTransaction(txManager),
      eventPublisher,
    );
  });

  it('re-raises StaffInvited for a pending first manager and keeps name and role untouched', async () => {
    const manager = pendingFirstManager();
    await repo.save(manager);
    eventBus.published.length = 0;

    const result = await useCase.execute(input());

    expect(result).toEqual({ sent: true, ready: true });
    expect(eventBus.published).toHaveLength(1);
    const event = eventBus.published[0] as StaffInvited;
    expect(event.eventName).toBe('StaffInvited');
    expect(event.tenantId).toBe(TENANT_A);
    expect(event.correlationId).toBe(CORRELATION_ID);
    expect(event.data.staffId).toBe(manager.id);
    const saved = await repo.findByTenantAndEmail(TENANT_A, EMAIL);
    expect(saved!.name).toBeNull();
    expect(saved!.role).toBe('MANAGER');
    expect(saved!.googleOAuthId).toBeNull();
  });

  it('publishes the event without writing the row, while the transaction is open', async () => {
    await repo.save(pendingFirstManager());
    const savesBefore = repo.saveCallCount;
    const drainedInsideTransaction: boolean[] = [];
    eventBus.onPublish = () => {
      drainedInsideTransaction.push(txManager.isInTransaction);
    };

    await useCase.execute(input());

    // The aggregate changes nothing, so no row is written (a save() would rewrite it from this read);
    // the event leaves through the shared event publisher, inside txManager.run so the outbox row and
    // the relay's after-commit dispatch belong to one transaction.
    expect(repo.saveCallCount).toBe(savesBefore);
    expect(eventPublisher.publishPendingCallCount).toBe(1);
    expect(drainedInsideTransaction).toEqual([true]);
  });

  it('answers { sent: false, ready: false } and raises nothing when the first manager row does not exist yet', async () => {
    const result = await useCase.execute(input());

    expect(result).toEqual({ sent: false, ready: false });
    expect(eventBus.published).toHaveLength(0);
  });

  it('answers { sent: false, ready: true } and raises nothing once the manager linked their Google account', async () => {
    await repo.save(pendingFirstManager());
    const linked = (await repo.findByTenantAndEmail(TENANT_A, EMAIL))!;
    linked.linkGoogleAccount('google-sub-dona', 'Dona Silva');
    await repo.save(linked);
    eventBus.published.length = 0;

    const result = await useCase.execute(input());

    expect(result).toEqual({ sent: false, ready: true });
    expect(eventBus.published).toHaveLength(0);
  });

  // Negative guarantee: only a pending, active MANAGER is a "first manager". The row cannot be
  // produced by the product inside the credential's 30 minutes, so this pins the guard, nothing more.
  it('treats a row that is not a MANAGER as absent: nothing is mailed', async () => {
    await repo.save(
      new StaffBuilder().withTenantId(TENANT_A).withEmail(EMAIL).withRole('STAFF').build(),
    );
    eventBus.published.length = 0;

    const result = await useCase.execute(input());

    expect(result).toEqual({ sent: false, ready: false });
    expect(eventBus.published).toHaveLength(0);
  });

  it('treats a deactivated row as absent: nothing is mailed', async () => {
    const manager = pendingFirstManager();
    manager.deactivate('00000000-0000-4000-8000-0000000000aa', 'corr-deactivate');
    await repo.save(manager);
    eventBus.published.length = 0;

    const result = await useCase.execute(input());

    expect(result).toEqual({ sent: false, ready: false });
    expect(eventBus.published).toHaveLength(0);
  });

  it('only touches the tenant it was called for when the same email is pending in two tenants', async () => {
    const managerA = pendingFirstManager(TENANT_A);
    const managerB = pendingFirstManager(TENANT_B);
    await repo.save(managerA);
    await repo.save(managerB);
    eventBus.published.length = 0;

    await useCase.execute(input({ tenantId: TENANT_A }));

    expect(eventBus.published).toHaveLength(1);
    expect(eventBus.published[0].tenantId).toBe(TENANT_A);
    expect((eventBus.published[0] as StaffInvited).data.staffId).toBe(managerA.id);
  });

  it('answers { sent: false, ready: false } for a tenant that has no such manager', async () => {
    await repo.save(pendingFirstManager(TENANT_B));
    eventBus.published.length = 0;

    const result = await useCase.execute(input({ tenantId: TENANT_A }));

    expect(result).toEqual({ sent: false, ready: false });
    expect(eventBus.published).toHaveLength(0);
  });

  it('finds the stored lowercase row for a mixed-case email', async () => {
    await repo.save(pendingFirstManager());

    const result = await useCase.execute(input({ email: 'Dona@LavaCar.COM.BR' }));

    expect(result).toEqual({ sent: true, ready: true });
  });

  it('rejects a malformed email with the shared value-object error before touching the repository', async () => {
    await expect(useCase.execute(input({ email: 'not-an-email' }))).rejects.toThrow(
      EmailValidationError,
    );
    expect(eventPublisher.publishPendingCallCount).toBe(0);
  });
});
