import { manifest, tree } from './journey-manifest.fixture';
import { generateOutputs, renderRouteMap, ROUTE_MAP } from './journey-manifest-outputs';

describe('renderRouteMap', () => {
  it('maps each entry route to the entry page, leaving out a retired journey', () => {
    const retired = manifest({
      id: 'manager/old',
      lifecycle: 'retired',
      entry: { screen: '01-list.html', route: '/dashboard/old' },
    });
    const map = JSON.parse(renderRouteMap([manifest(), retired])) as Record<string, string>;
    const { prototypeDir, entry } = manifest();
    expect(map).toEqual({ [entry.route as string]: `${prototypeDir}/${entry.screen}` });
  });

  it('is one of the generated files', () => {
    const files = tree();
    const outputs = generateOutputs({
      read: (path) => files[path] as string,
      exists: (path) => path in files,
      list: (folder) => Object.keys(files).filter((path) => path.startsWith(`${folder}/`)),
    });
    expect(outputs.get(ROUTE_MAP)).toBe(renderRouteMap([manifest()]));
  });
});
