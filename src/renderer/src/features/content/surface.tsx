import {
  A2uiSurface,
  createBinderlessComponentImplementation,
  type ReactCatalogComponent,
} from '@a2ui/react';
import { MessageProcessor, STRICT_VALIDATION } from '@a2ui/web_core';
import { Catalog, CommonSchemas } from '@a2ui/web_core/v1_0';
import { CircleAlert } from 'lucide-react';
import { Component, type FC, type ReactNode, useMemo } from 'react';
import { z } from 'zod';
import {
  A2UI_VERSION,
  CATALOG_ID,
  type ComponentName,
  type ComponentProps,
  componentSchemas,
} from '@shared/a2ui';
import { Chart, Comparison, DataTable, EvidenceCard, Statistic } from './blocks';
import { CitationMark } from './source-link';

/*
 * The catalog holds only the components below. It has no component that loads media or opens an
 * address, and no functions, so a message can do nothing except show text and numbers.
 */

const views: { [Name in ComponentName]: FC<ComponentProps<Name>> } = {
  Citation: CitationMark,
  EvidenceCard,
  DataTable,
  Comparison,
  Statistic,
  Chart,
};

const blocks = (Object.keys(views) as ComponentName[]).map((name) => {
  const schema = componentSchemas[name];
  const View = views[name] as FC<object>;
  return createBinderlessComponentImplementation({ name, schema }, ({ context }) => (
    // Properties are plain values, so check them directly instead of resolving bindings.
    <View {...schema.parse(context.componentModel.properties)} />
  ));
});

const stackSchema = z.object({ children: CommonSchemas.ChildList }).strict();

const stack = createBinderlessComponentImplementation(
  { name: 'Stack', schema: stackSchema },
  ({ context, buildChild }) => {
    const { children } = stackSchema.parse(context.componentModel.properties);
    return (
      <div className="flex flex-col gap-4">
        {Array.isArray(children) && children.map((id) => buildChild(id))}
      </div>
    );
  },
);

function createSurface(messages: unknown) {
  const catalog = new Catalog<ReactCatalogComponent>(CATALOG_ID, A2UI_VERSION, [stack, ...blocks]);
  const processor = new MessageProcessor([catalog], undefined, {
    version: A2UI_VERSION,
    validationConfig: STRICT_VALIDATION,
  });
  try {
    const errors = processor.processMessagesWithErrors(messages);
    const [surface] = processor.getSurfaces().values();
    return errors.length === 0 ? surface : undefined;
  } catch {
    return undefined;
  }
}

function Fallback() {
  return (
    <p className="flex items-center gap-2 text-text-muted">
      <CircleAlert size={16} aria-hidden />
      This content cannot be shown.
    </p>
  );
}

class RenderGuard extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    return this.state.failed ? <Fallback /> : this.props.children;
  }
}

/** Shows A2UI messages. Messages that are not valid show a short notice instead. */
export function Surface({ messages }: { messages: unknown }) {
  const surface = useMemo(() => createSurface(messages), [messages]);
  if (!surface?.componentsModel.get('root')) return <Fallback />;
  return (
    <RenderGuard key={surface.id}>
      <A2uiSurface surface={surface} />
    </RenderGuard>
  );
}
