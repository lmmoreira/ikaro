import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { ServiceResourceRequirementEntity } from '../../contexts/booking/infrastructure/entities/service-resource-requirement.entity';
import { ResourceType } from '../../contexts/booking/domain/resource.types';
import { ServiceResourceRequirementEntityBuilder } from '../builders/booking/index';
import { uuidv7 } from '../../shared/domain/uuid-v7';
import { actorHeaders } from './actor-headers';

export interface SameTypeService {
  serviceId: string;
  requirementIds: string[];
  resourceIds: string[];
}

export async function createEquipmentResource(
  app: INestApplication,
  tenantId: string,
  actorId: string,
  name: string,
): Promise<string> {
  const { body } = await request(app.getHttpServer())
    .post('/resources')
    .set(actorHeaders(tenantId, actorId))
    .send({ type: 'EQUIPMENT', name })
    .expect(201);
  return body.id as string;
}

// TD72: a service holding two requirements of one resource type (a lighting kit and a camera, both
// EQUIPMENT). The editor cannot configure that until Story 4, so the first requirement goes through
// the API and the second row is inserted straight into the table, which no longer carries a
// unique-by-type constraint. Both use `mode` and draw on the same `resourceCount` resources.
export async function createSameTypeService(
  app: INestApplication,
  ds: DataSource,
  options: {
    tenantId: string;
    actorId: string;
    resourceCount: number;
    mode?: 'AUTO_ANY' | 'CUSTOMER_CHOICE';
    resourceNamePrefix: string;
    recurrenceEligible?: boolean;
  },
): Promise<SameTypeService> {
  const { tenantId, actorId, resourceCount, resourceNamePrefix } = options;
  const mode = options.mode ?? 'AUTO_ANY';
  const resourceIds: string[] = [];
  for (let i = 0; i < resourceCount; i += 1) {
    resourceIds.push(
      await createEquipmentResource(app, tenantId, actorId, `${resourceNamePrefix}-${i}`),
    );
  }
  const { body } = await request(app.getHttpServer())
    .post('/services')
    .set(actorHeaders(tenantId, actorId))
    .send({
      name: 'Photo session',
      description: 'Lighting kit and camera',
      priceAmount: 100,
      durationMinutes: 30,
      loyaltyPointsValue: 5,
      requiresPickupAddress: false,
    })
    .expect(201);
  const serviceId = body.id as string;
  await request(app.getHttpServer())
    .patch(`/services/${serviceId}/resource-requirements`)
    .set(actorHeaders(tenantId, actorId))
    .send({
      resourceRequirements: [
        {
          type: 'EQUIPMENT',
          selectionMode: mode,
          resourcePoolIds: resourceIds,
          requiredQuantity: 1,
          label: 'Lighting kit',
        },
      ],
    })
    .expect(200);
  const secondId = uuidv7();
  await ds
    .getRepository(ServiceResourceRequirementEntity)
    .insert(
      new ServiceResourceRequirementEntityBuilder()
        .withId(secondId)
        .withTenantId(tenantId)
        .withServiceId(serviceId)
        .withResourceType(ResourceType.EQUIPMENT)
        .withSelectionMode(mode)
        .withRequiredQuantity(1)
        .withLabel('Camera')
        .withPosition(1)
        .build(),
    );
  for (const resourceId of resourceIds) {
    await ds.query(
      `INSERT INTO booking.service_resource_requirement_pool (tenant_id, requirement_id, resource_id)
       VALUES ($1, $2, $3)`,
      [tenantId, secondId, resourceId],
    );
  }
  const requirements = await ds
    .getRepository(ServiceResourceRequirementEntity)
    .find({ where: { tenantId, serviceId }, order: { position: 'ASC' } });
  return { serviceId, requirementIds: requirements.map((r) => r.id), resourceIds };
}
