// @tier standard

import { DataSource } from 'typeorm';
import { createTestDataSource } from '../../../../test/test-datasource';
import { ServiceBuilder } from '../../../../test/builders/booking/index';
import { InMemoryTenantSettingsPort } from '../../../../test/infrastructure/in-memory-tenant-settings.port';
import { Money } from '../../../../shared/value-objects/money';
import { ServiceEntity } from '../entities/service.entity';
import { TypeOrmServiceRepository } from './typeorm-service.repository';

describe('TypeOrmServiceRepository (integration)', () => {
  let dataSource: DataSource;
  let repo: TypeOrmServiceRepository;

  beforeAll(async () => {
    dataSource = await createTestDataSource();
    repo = new TypeOrmServiceRepository(
      dataSource.getRepository(ServiceEntity),
      new InMemoryTenantSettingsPort(),
    );
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  it('saves a service and retrieves it — all fields survive the round-trip', async () => {
    const service = new ServiceBuilder()
      .withTenantId('00000000-0000-0000-0000-000000000050')
      .withName('Lavagem Completa')
      .withPrice(Money.from(150, 'BRL'))
      .withDurationMinutes(60)
      .withLoyaltyPointsValue(10)
      .build();

    await repo.save(service);

    const found = await repo.findById(service.id, '00000000-0000-0000-0000-000000000050');
    expect(found).not.toBeNull();
    expect(found!.id).toBe(service.id);
    expect(found!.name).toBe('Lavagem Completa');
    expect(found!.price.amount.toNumber()).toBe(150);
    expect(found!.price.currency).toBe('BRL');
    expect(found!.price.format('pt-BR')).toBe('R$\u00A0150,00');
    expect(found!.durationMinutes).toBe(60);
    expect(found!.loyaltyPointsValue).toBe(10);
    expect(found!.isActive).toBe(true);
  });

  it('findAllByTenant returns only active services when onlyActive=true', async () => {
    const tenantId = '00000000-0000-0000-0000-000000000051';

    const active = new ServiceBuilder().withTenantId(tenantId).withName('Ativo').build();
    const inactive = new ServiceBuilder().withTenantId(tenantId).withName('Inativo').build();
    inactive.deactivate();

    await repo.save(active);
    await repo.save(inactive);

    const results = await repo.findAllByTenant(tenantId, { status: 'ACTIVE' });
    expect(results.every((s) => s.isActive)).toBe(true);
    expect(results.some((s) => s.name === 'Ativo')).toBe(true);
    expect(results.some((s) => s.name === 'Inativo')).toBe(false);
  });

  it('findById returns null for wrong tenant (isolation)', async () => {
    const service = new ServiceBuilder()
      .withTenantId('00000000-0000-0000-0000-000000000052')
      .build();
    await repo.save(service);

    const result = await repo.findById(service.id, '00000000-0000-0000-0000-000000000099');
    expect(result).toBeNull();
  });

  it('existsById is true for the owning tenant, false for another tenant and for an unknown id (isolation)', async () => {
    const tenantId = '00000000-0000-0000-0000-000000000055';
    const service = new ServiceBuilder().withTenantId(tenantId).build();
    await repo.save(service);

    await expect(repo.existsById(service.id, tenantId)).resolves.toBe(true);
    await expect(repo.existsById(service.id, '00000000-0000-0000-0000-000000000099')).resolves.toBe(
      false,
    );
    await expect(repo.existsById('00000000-0000-4000-8000-0000000000ff', tenantId)).resolves.toBe(
      false,
    );
  });

  it('findCancellationWindowOverrides returns each override (null when inheriting) and nothing for another tenant or an unknown id (isolation)', async () => {
    const tenantId = '00000000-0000-0000-0000-000000000056';
    const overridden = new ServiceBuilder()
      .withTenantId(tenantId)
      .withBookingPolicy({ cancellationWindowHoursOverride: 2 })
      .build();
    const zero = new ServiceBuilder()
      .withTenantId(tenantId)
      .withBookingPolicy({ cancellationWindowHoursOverride: 0 })
      .build();
    const inheriting = new ServiceBuilder().withTenantId(tenantId).build();
    await repo.save(overridden);
    await repo.save(zero);
    await repo.save(inheriting);
    const ids = [overridden.id, zero.id, inheriting.id, '00000000-0000-4000-8000-0000000000fe'];

    const own = await repo.findCancellationWindowOverrides(ids, tenantId);
    const other = await repo.findCancellationWindowOverrides(
      ids,
      '00000000-0000-0000-0000-000000000099',
    );

    expect(own).toEqual(
      new Map([
        [overridden.id, 2],
        [zero.id, 0],
        [inheriting.id, null],
      ]),
    );
    expect(other.size).toBe(0);
  });

  it('search treats a typed _ as literal text, scoped to the tenant (TD54-S4)', async () => {
    const tenantId = '00000000-0000-0000-0000-0000000054b1';
    const otherTenantId = '00000000-0000-0000-0000-0000000054b2';

    const literal = new ServiceBuilder().withTenantId(tenantId).withName('Vip_Premium').build();
    const plain = new ServiceBuilder().withTenantId(tenantId).withName('Lavagem').build();
    const otherTenantLiteral = new ServiceBuilder()
      .withTenantId(otherTenantId)
      .withName('Vip_Outro')
      .build();
    await repo.save(literal);
    await repo.save(plain);
    await repo.save(otherTenantLiteral);

    const results = await repo.findAllByTenant(tenantId, { search: '_' });

    expect(results.map((s) => s.id)).toEqual([literal.id]);
  });

  it('findAllByTenant returns only services for the given tenant', async () => {
    const tenantA = '00000000-0000-0000-0000-000000000053';
    const tenantB = '00000000-0000-0000-0000-000000000054';

    const svcA1 = new ServiceBuilder().withTenantId(tenantA).withName('Serviço A1').build();
    const svcA2 = new ServiceBuilder().withTenantId(tenantA).withName('Serviço A2').build();
    const svcB = new ServiceBuilder().withTenantId(tenantB).withName('Serviço B').build();

    await repo.save(svcA1);
    await repo.save(svcA2);
    await repo.save(svcB);

    const results = await repo.findAllByTenant(tenantA);
    expect(results.every((s) => s.tenantId === tenantA)).toBe(true);
    expect(results.some((s) => s.name === 'Serviço A1')).toBe(true);
    expect(results.some((s) => s.name === 'Serviço A2')).toBe(true);
    expect(results.some((s) => s.name === 'Serviço B')).toBe(false);
  });
});
