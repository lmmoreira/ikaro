import { Inject, Injectable } from '@nestjs/common';
import {
  APPLICATION_CONFIG,
  IApplicationConfig,
} from '../../../../../shared/ports/application-config.port';
import { escapeHtml } from '../../../../../shared/utils/escape-html';
import { NotificationTemplateKey } from '../../../domain/notification-template-key.enum';
import {
  ITenantAdmittedTransaction,
  TENANT_ADMITTED_TRANSACTION,
} from '../../../../../shared/ports/tenant-admitted-transaction.port';
import { SendStaffInvitationDto } from '../../dtos/send-staff-invitation.dto';
import { BaseNotificationDto } from '../../dtos/base-notification.dto';
import {
  INotificationDispatcher,
  NOTIFICATION_DISPATCHER,
} from '../../ports/notification-dispatcher.port';
import {
  INotificationLogRepository,
  NOTIFICATION_LOG_REPOSITORY,
} from '../../ports/notification-log-repository.port';
import { IInboxRepository, INBOX_REPOSITORY } from '../../../../../shared/ports/inbox.port';
import {
  INotificationStaffPort,
  NOTIFICATION_STAFF_PORT,
} from '../../ports/notification-staff.port';
import {
  INotificationPlatformPort,
  NOTIFICATION_PLATFORM_PORT,
} from '../../ports/notification-platform.port';
import {
  INotificationTemplateRepository,
  NOTIFICATION_TEMPLATE_REPOSITORY,
} from '../../ports/notification-template-repository.port';
import { ILocalizationPort, LOCALIZATION_PORT } from '../../ports/localization.port';
import { DEFAULT_LOCALE } from '../../../domain/notification-locale.constants';
import { TemplateVariables } from '../../../domain/notification-template-key.mapping';
import { BaseNotificationUseCase } from '../base-notification.use-case';

const TRIGGER = NotificationTemplateKey.STAFF_INVITATION;

export interface SendStaffInvitationUseCaseInput extends BaseNotificationDto {
  staffId: SendStaffInvitationDto['staffId'];
}

export interface SendStaffInvitationUseCaseResult {
  sent: boolean;
}

@Injectable()
export class SendStaffInvitationUseCase extends BaseNotificationUseCase {
  constructor(
    @Inject(NOTIFICATION_LOG_REPOSITORY) logRepo: INotificationLogRepository,
    @Inject(INBOX_REPOSITORY) inboxRepo: IInboxRepository,
    @Inject(NOTIFICATION_DISPATCHER) dispatcher: INotificationDispatcher,
    @Inject(NOTIFICATION_STAFF_PORT) private readonly staffPort: INotificationStaffPort,
    @Inject(NOTIFICATION_PLATFORM_PORT) private readonly tenantPort: INotificationPlatformPort,
    @Inject(TENANT_ADMITTED_TRANSACTION) tx: ITenantAdmittedTransaction,
    @Inject(NOTIFICATION_TEMPLATE_REPOSITORY)
    private readonly templateRepo: INotificationTemplateRepository,
    @Inject(LOCALIZATION_PORT) private readonly localizationPort: ILocalizationPort,
    @Inject(APPLICATION_CONFIG) private readonly config: IApplicationConfig,
  ) {
    super(logRepo, inboxRepo, dispatcher, tx);
  }

  async execute(input: SendStaffInvitationUseCaseInput): Promise<SendStaffInvitationUseCaseResult> {
    const templates = await this.templateRepo.findAllByTriggerEvent(input.tenantId, TRIGGER);
    if (templates.length === 0) {
      this.logger.warn('No template found — skipping', {
        tenantId: input.tenantId,
        triggerEvent: TRIGGER,
      });
      return { sent: false };
    }

    const [staff, tenant] = await Promise.all([
      this.staffPort.getStaffInfo(input.staffId, input.tenantId),
      this.tenantPort.getTenantInfo(input.tenantId),
    ]);
    if (!staff || !tenant) return { sent: false };

    this.localizeTemplates(templates, this.localizationPort, tenant.locale ?? DEFAULT_LOCALE);

    const activationLink = `${this.config.getOrThrow('FRONTEND_URL')}/dashboard/login?tenantSlug=${encodeURIComponent(tenant.slug)}`;

    // tenantName is typed by the tenant owner, so it is escaped like any other value; render()
    // unescapes it again for the plain-text subject.
    const variables: TemplateVariables<typeof TRIGGER> = {
      staffName: escapeHtml(staff.name ?? staff.email),
      tenantName: escapeHtml(tenant.name),
      activationLink,
    };
    const sent = await this.dispatchTemplates(templates, input, staff.email, variables);
    return { sent };
  }
}
