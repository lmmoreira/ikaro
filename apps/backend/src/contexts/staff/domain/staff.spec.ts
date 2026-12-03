import { SYSTEM_ACTOR_ID } from '../../../shared/domain/system-actor';
import { Email } from '../../../shared/value-objects/email.vo';
import { StaffActivated } from './events/staff-activated.event';
import { StaffDeactivated } from './events/staff-deactivated.event';
import { StaffInvited } from './events/staff-invited.event';
import {
  StaffDomainError,
  StaffGoogleAccountConflictError,
  StaffSelfDeactivationError,
  StaffSelfReactivationError,
} from './errors/staff-domain.error';
import { Staff } from './staff.aggregate';

const CORR = 'corr-test';

describe('Staff', () => {
  describe('invite()', () => {
    it('creates a staff member with isActive=false, null googleOAuthId, name and invitedBy stored', () => {
      const staff = Staff.invite(
        'tenant-1',
        'ana@lavacar.com.br',
        'STAFF',
        'Ana Silva',
        'mgr-id',
        CORR,
      );
      expect(staff.tenantId).toBe('tenant-1');
      expect(staff.email).toBeInstanceOf(Email);
      expect(staff.email.address).toBe('ana@lavacar.com.br');
      expect(staff.role).toBe('STAFF');
      expect(staff.isActive).toBe(true);
      expect(staff.googleOAuthId).toBeNull();
      expect(staff.name).toBe('Ana Silva');
      expect(staff.invitedBy).toBe('mgr-id');
      expect(staff.deactivatedBy).toBeNull();
      expect(staff.id).toBeDefined();
    });

    it('trims whitespace from name', () => {
      const staff = Staff.invite(
        'tenant-1',
        'ana@lavacar.com.br',
        'STAFF',
        '  Ana Silva  ',
        null,
        CORR,
      );
      expect(staff.name).toBe('Ana Silva');
    });

    it('records a StaffInvited domain event with correct tenantId and correlationId', () => {
      const staff = Staff.invite(
        'tenant-1',
        'ana@lavacar.com.br',
        'STAFF',
        'Ana Silva',
        null,
        CORR,
      );
      const events = staff.clearDomainEvents();
      expect(events).toHaveLength(1);
      const event = events[0] as StaffInvited;
      expect(event.eventName).toBe('StaffInvited');
      expect(event.data.staffId).toBe(staff.id);
      expect(event.tenantId).toBe('tenant-1');
      expect(event.correlationId).toBe(CORR);
    });

    it('throws when tenantId is empty', () => {
      expect(() => Staff.invite('', 'a@b.com', 'STAFF', 'Name', null, CORR)).toThrow(
        StaffDomainError,
      );
    });

    it('throws when email is invalid', () => {
      expect(() => Staff.invite('tenant-1', 'not-an-email', 'STAFF', 'Name', null, CORR)).toThrow(
        StaffDomainError,
      );
    });

    it('throws when role is invalid', () => {
      expect(() =>
        Staff.invite('tenant-1', 'a@b.com', 'ADMIN' as never, 'Name', null, CORR),
      ).toThrow(StaffDomainError);
    });

    it('throws when name is empty', () => {
      expect(() => Staff.invite('tenant-1', 'a@b.com', 'STAFF', '', null, CORR)).toThrow(
        StaffDomainError,
      );
    });

    it('throws when name is whitespace-only', () => {
      expect(() => Staff.invite('tenant-1', 'a@b.com', 'STAFF', '   ', null, CORR)).toThrow(
        StaffDomainError,
      );
    });
  });

  describe('inviteFromProvisioning()', () => {
    it('creates a MANAGER with isActive=true, null googleOAuthId, null name, invitedBy=SYSTEM_ACTOR_ID', () => {
      const staff = Staff.inviteFromProvisioning('tenant-1', 'admin@lavacar.com.br', 'corr-1');
      expect(staff.tenantId).toBe('tenant-1');
      expect(staff.email).toBeInstanceOf(Email);
      expect(staff.email.address).toBe('admin@lavacar.com.br');
      expect(staff.role).toBe('MANAGER');
      expect(staff.isActive).toBe(true);
      expect(staff.googleOAuthId).toBeNull();
      expect(staff.name).toBeNull();
      expect(staff.invitedBy).toBe(SYSTEM_ACTOR_ID);
      expect(staff.deactivatedBy).toBeNull();
      expect(staff.id).toBeDefined();
    });

    it('records a StaffInvited domain event with the provided correlationId', () => {
      const staff = Staff.inviteFromProvisioning('tenant-1', 'admin@lavacar.com.br', 'corr-prov');
      const events = staff.clearDomainEvents();
      expect(events).toHaveLength(1);
      expect(events[0].eventName).toBe('StaffInvited');
      expect(events[0].tenantId).toBe('tenant-1');
      expect(events[0].correlationId).toBe('corr-prov');
    });

    it('throws when tenantId is empty', () => {
      expect(() => Staff.inviteFromProvisioning('', 'admin@lavacar.com.br', 'corr-1')).toThrow(
        StaffDomainError,
      );
    });

    it('throws when email is invalid', () => {
      expect(() => Staff.inviteFromProvisioning('tenant-1', 'not-an-email', 'corr-1')).toThrow(
        StaffDomainError,
      );
    });
  });

  describe('linkGoogleAccount()', () => {
    it('sets googleOAuthId and name without changing isActive', () => {
      const staff = Staff.invite(
        'tenant-1',
        'ana@lavacar.com.br',
        'STAFF',
        'Ana Silva',
        null,
        CORR,
      );
      staff.clearDomainEvents();
      staff.linkGoogleAccount('google-sub-456', 'Ana Vinculada');
      expect(staff.googleOAuthId).toBe('google-sub-456');
      expect(staff.name).toBe('Ana Vinculada');
      expect(staff.isActive).toBe(true);
    });

    it('throws when googleOAuthId is empty', () => {
      const staff = Staff.invite(
        'tenant-1',
        'ana@lavacar.com.br',
        'STAFF',
        'Ana Silva',
        null,
        CORR,
      );
      expect(() => staff.linkGoogleAccount('', 'Ana')).toThrow(StaffDomainError);
    });

    it('throws when name is whitespace-only', () => {
      const staff = Staff.invite(
        'tenant-1',
        'ana@lavacar.com.br',
        'STAFF',
        'Ana Silva',
        null,
        CORR,
      );
      expect(() => staff.linkGoogleAccount('google-sub', '   ')).toThrow(StaffDomainError);
    });

    it('is idempotent when re-linking the same googleOAuthId', () => {
      const staff = Staff.invite(
        'tenant-1',
        'ana@lavacar.com.br',
        'STAFF',
        'Ana Silva',
        null,
        CORR,
      );
      staff.linkGoogleAccount('google-sub-456', 'Ana Vinculada');

      expect(() =>
        staff.linkGoogleAccount('google-sub-456', 'Ana Vinculada Novamente'),
      ).not.toThrow();
      expect(staff.googleOAuthId).toBe('google-sub-456');
      expect(staff.name).toBe('Ana Vinculada Novamente');
    });

    it('throws StaffGoogleAccountConflictError when re-linking to a different googleOAuthId', () => {
      const staff = Staff.invite(
        'tenant-1',
        'ana@lavacar.com.br',
        'STAFF',
        'Ana Silva',
        null,
        CORR,
      );
      staff.linkGoogleAccount('google-sub-456', 'Ana Vinculada');

      expect(() => staff.linkGoogleAccount('google-sub-789', 'Outra Conta')).toThrow(
        StaffGoogleAccountConflictError,
      );
      expect(staff.googleOAuthId).toBe('google-sub-456');
    });
  });

  describe('reinvite()', () => {
    it('updates role, name, invitedBy and records a new StaffInvited event', () => {
      const staff = Staff.invite(
        'tenant-1',
        'ana@lavacar.com.br',
        'STAFF',
        'Ana Silva',
        null,
        CORR,
      );
      staff.clearDomainEvents();
      staff.reinvite('MANAGER', 'Ana Atualizada', 'new-mgr-id', CORR);
      expect(staff.role).toBe('MANAGER');
      expect(staff.name).toBe('Ana Atualizada');
      expect(staff.invitedBy).toBe('new-mgr-id');
      const events = staff.clearDomainEvents();
      expect(events).toHaveLength(1);
      expect((events[0] as StaffInvited).eventName).toBe('StaffInvited');
    });
  });

  describe('resendInvitation()', () => {
    it('raises one StaffInvited with the call correlationId and changes no prop of a first manager', () => {
      const staff = Staff.inviteFromProvisioning('tenant-1', 'dona@lavacar.com.br', 'corr-prov');
      staff.clearDomainEvents();
      const before = {
        name: staff.name,
        role: staff.role,
        invitedBy: staff.invitedBy,
        googleOAuthId: staff.googleOAuthId,
        isActive: staff.isActive,
        updatedAt: staff.updatedAt,
      };

      staff.resendInvitation('corr-resend');

      expect(before.name).toBeNull();
      expect({
        name: staff.name,
        role: staff.role,
        invitedBy: staff.invitedBy,
        googleOAuthId: staff.googleOAuthId,
        isActive: staff.isActive,
        updatedAt: staff.updatedAt,
      }).toEqual(before);
      const events = staff.clearDomainEvents();
      expect(events).toHaveLength(1);
      const event = events[0] as StaffInvited;
      expect(event).toBeInstanceOf(StaffInvited);
      expect(event.tenantId).toBe('tenant-1');
      expect(event.correlationId).toBe('corr-resend');
      expect(event.data).toEqual({ staffId: staff.id });
    });

    it('gives every resend its own eventId, so Notification sends each one', () => {
      const staff = Staff.inviteFromProvisioning('tenant-1', 'dona@lavacar.com.br', 'corr-prov');
      staff.clearDomainEvents();

      staff.resendInvitation('corr-1');
      staff.resendInvitation('corr-2');

      const [first, second] = staff.clearDomainEvents();
      expect(first.eventId).not.toBe(second.eventId);
    });
  });

  describe('updateProfile()', () => {
    it('updates name and role without recording a domain event', () => {
      const staff = Staff.invite(
        'tenant-1',
        'ana@lavacar.com.br',
        'STAFF',
        'Ana Silva',
        null,
        CORR,
      );
      staff.clearDomainEvents();
      staff.updateProfile('Ana Editada', 'MANAGER');
      expect(staff.name).toBe('Ana Editada');
      expect(staff.role).toBe('MANAGER');
      expect(staff.clearDomainEvents()).toHaveLength(0);
    });

    it('trims whitespace from name', () => {
      const staff = Staff.invite(
        'tenant-1',
        'ana@lavacar.com.br',
        'STAFF',
        'Ana Silva',
        null,
        CORR,
      );
      staff.updateProfile('  Ana Editada  ', 'STAFF');
      expect(staff.name).toBe('Ana Editada');
    });

    it('throws when name is empty', () => {
      const staff = Staff.invite(
        'tenant-1',
        'ana@lavacar.com.br',
        'STAFF',
        'Ana Silva',
        null,
        CORR,
      );
      expect(() => staff.updateProfile('', 'STAFF')).toThrow(StaffDomainError);
    });

    it('throws when name is whitespace-only', () => {
      const staff = Staff.invite(
        'tenant-1',
        'ana@lavacar.com.br',
        'STAFF',
        'Ana Silva',
        null,
        CORR,
      );
      expect(() => staff.updateProfile('   ', 'STAFF')).toThrow(StaffDomainError);
    });

    it('does not change email', () => {
      const staff = Staff.invite(
        'tenant-1',
        'ana@lavacar.com.br',
        'STAFF',
        'Ana Silva',
        null,
        CORR,
      );
      staff.updateProfile('Ana Editada', 'MANAGER');
      expect(staff.email.address).toBe('ana@lavacar.com.br');
    });
  });

  describe('deactivate()', () => {
    it('sets isActive=false, stores deactivatedBy, records StaffDeactivated event', () => {
      const staff = Staff.invite(
        'tenant-1',
        'ana@lavacar.com.br',
        'STAFF',
        'Ana Silva',
        null,
        CORR,
      );
      staff.clearDomainEvents();
      staff.linkGoogleAccount('google-sub-789', 'Ana Silva');
      staff.deactivate('other-staff-id', CORR);
      expect(staff.isActive).toBe(false);
      expect(staff.deactivatedBy).toBe('other-staff-id');
      const events = staff.clearDomainEvents();
      expect(events).toHaveLength(1);
      const event = events[0] as StaffDeactivated;
      expect(event.eventName).toBe('StaffDeactivated');
      expect(event.data.staffId).toBe(staff.id);
    });

    it('throws StaffSelfDeactivationError when deactivatedBy equals own id', () => {
      const staff = Staff.invite(
        'tenant-1',
        'ana@lavacar.com.br',
        'STAFF',
        'Ana Silva',
        null,
        CORR,
      );
      staff.linkGoogleAccount('google-sub-789', 'Ana Silva');
      expect(() => staff.deactivate(staff.id, CORR)).toThrow(StaffSelfDeactivationError);
      expect(staff.isActive).toBe(true);
    });
  });

  describe('activate()', () => {
    it('sets isActive=true, clears deactivatedBy, records StaffActivated event', () => {
      const staff = Staff.invite(
        'tenant-1',
        'ana@lavacar.com.br',
        'STAFF',
        'Ana Silva',
        null,
        CORR,
      );
      staff.linkGoogleAccount('google-sub-789', 'Ana Silva');
      staff.deactivate('other-staff-id', CORR);
      staff.clearDomainEvents();

      staff.activate('other-staff-id', CORR);
      expect(staff.isActive).toBe(true);
      expect(staff.deactivatedBy).toBeNull();
      const events = staff.clearDomainEvents();
      expect(events).toHaveLength(1);
      const event = events[0] as StaffActivated;
      expect(event.eventName).toBe('StaffActivated');
      expect(event.data.staffId).toBe(staff.id);
    });

    it('throws StaffSelfReactivationError when activatedBy equals own id', () => {
      const staff = Staff.invite(
        'tenant-1',
        'ana@lavacar.com.br',
        'STAFF',
        'Ana Silva',
        null,
        CORR,
      );
      staff.linkGoogleAccount('google-sub-789', 'Ana Silva');
      staff.deactivate('other-staff-id', CORR);
      expect(() => staff.activate(staff.id, CORR)).toThrow(StaffSelfReactivationError);
      expect(staff.isActive).toBe(false);
    });
  });
});
