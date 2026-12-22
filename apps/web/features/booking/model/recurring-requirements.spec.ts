import { describe, expect, it } from 'vitest';
import {
  autoRequirement,
  choiceRequirement,
  hotsiteServiceBookingDefaults,
  makeHotsiteService,
  optionsEntryOf,
} from '@/test-utils';
import {
  choiceRequirements,
  optionsForChoice,
  requirementLines,
  visibleRequirementLines,
} from './recurring-requirements';

function studio(resourceRequirements: ReturnType<typeof choiceRequirement>[]) {
  return makeHotsiteService({
    bookingPolicy: { ...hotsiteServiceBookingDefaults.bookingPolicy, recurrenceEligible: true },
    resourceRequirements,
  });
}

const named = (...names: string[]): { resourceId: string; name: string }[] =>
  names.map((name) => ({ resourceId: name, name }));

describe('requirementLines', () => {
  it('keeps the service order, interleaving automatic and choice requirements', () => {
    const photographer = choiceRequirement('STAFF', 'Photographer');
    const room = autoRequirement('ROOM', 'AUTO_ANY', 'Studio room');
    const kit = choiceRequirement('EQUIPMENT', 'Lighting kit');
    const service = studio([photographer, room, kit]);

    expect(requirementLines(service).map((line) => line.requirementId)).toEqual([
      photographer.requirementId,
      room.requirementId,
      kit.requirementId,
    ]);
    expect(requirementLines(service).map((line) => line.choiceIndex)).toEqual([0, null, 1]);
  });

  it('keeps two same-type choice requirements distinct by id and label', () => {
    const kit = choiceRequirement('EQUIPMENT', 'Lighting kit');
    const camera = choiceRequirement('EQUIPMENT', 'Studio camera');
    const lines = choiceRequirements(studio([kit, camera]));

    expect(lines.map((line) => [line.requirementId, line.label, line.choiceIndex])).toEqual([
      [kit.requirementId, 'Lighting kit', 0],
      [camera.requirementId, 'Studio camera', 1],
    ]);
  });

  it('keeps two same-type automatic requirements with different labels distinct', () => {
    const left = autoRequirement('EQUIPMENT', 'AUTO_ANY', 'Left rig');
    const right = autoRequirement('EQUIPMENT', 'AUTO_ANY', 'Right rig');
    const lines = visibleRequirementLines(studio([left, right]));

    expect(lines.map((line) => [line.requirementId, line.label])).toEqual([
      [left.requirementId, 'Left rig'],
      [right.requirementId, 'Right rig'],
    ]);
    expect(new Set(lines.map((line) => line.requirementId)).size).toBe(2);
  });
});

describe('optionsForChoice', () => {
  const kit = choiceRequirement('EQUIPMENT', 'Lighting kit');
  const camera = choiceRequirement('EQUIPMENT', 'Studio camera');
  const service = studio([kit, camera]);
  const [kitLine, cameraLine] = choiceRequirements(service);

  it('joins the options entry by requirement id, whatever order the response comes in', () => {
    const options = [
      optionsEntryOf(camera, named('camera-a', 'camera-b')),
      optionsEntryOf(kit, named('kit-a')),
    ];

    expect(optionsForChoice(options, kitLine).map((option) => option.name)).toEqual(['kit-a']);
    expect(optionsForChoice(options, cameraLine).map((option) => option.name)).toEqual([
      'camera-a',
      'camera-b',
    ]);
  });

  it('never gives the other requirement of the same type its resources when its entry is missing', () => {
    const onlyKit = [optionsEntryOf(kit, named('kit-a'))];

    expect(optionsForChoice(onlyKit, kitLine).map((option) => option.name)).toEqual(['kit-a']);
    expect(optionsForChoice(onlyKit, cameraLine)).toEqual([]);
  });
});
