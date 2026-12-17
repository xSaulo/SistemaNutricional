import { type GuideBlock, type GuideText, parseGuide } from '@sn/shared';
import { Fragment, useMemo } from 'react';
import { GuideFigure } from './illustrations';

function Inline({ content }: { content: GuideText[] }) {
  return (
    <>
      {content.map((t, i) =>
        t.bold ? (
          <strong key={i} className="font-semibold">
            {t.text}
          </strong>
        ) : (
          <Fragment key={i}>{t.text}</Fragment>
        ),
      )}
    </>
  );
}

function Block({ block }: { block: GuideBlock }) {
  switch (block.type) {
    case 'heading':
      return block.level === 2 ? (
        <h2 className="pt-2 text-lg font-semibold">
          <Inline content={block.content} />
        </h2>
      ) : (
        <h3 className="font-semibold">
          <Inline content={block.content} />
        </h3>
      );
    case 'paragraph':
      return (
        <p>
          <Inline content={block.content} />
        </p>
      );
    case 'list': {
      const Tag = block.ordered ? 'ol' : 'ul';
      return (
        <Tag className={block.ordered ? 'list-decimal space-y-1 pl-6' : 'list-disc space-y-1 pl-6'}>
          {block.items.map((item, i) => (
            <li key={i}>
              <Inline content={item} />
            </li>
          ))}
        </Tag>
      );
    }
    case 'tip':
      return (
        <p className="rounded-md border-l-4 border-primary bg-primary/10 px-3 py-2 text-sm">
          <Inline content={block.content} />
        </p>
      );
    case 'table':
      return (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left">
                {block.header.map((c, i) => (
                  <th key={i} className="px-2 py-1.5 font-medium">
                    <Inline content={c} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, r) => (
                <tr key={r} className="border-b last:border-0">
                  {row.map((c, i) => (
                    <td key={i} className="px-2 py-1.5">
                      <Inline content={c} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case 'illustration':
      return <GuideFigure name={block.key} caption={block.caption} />;
  }
}

/** El texto de una guía con su formato. No usa HTML: cada bloque es un elemento de React. */
export function GuideBody({ source }: { source: string }) {
  const { blocks } = useMemo(() => parseGuide(source), [source]);
  return (
    <div className="space-y-3 leading-relaxed">
      {blocks.map((b, i) => (
        <Block key={i} block={b} />
      ))}
    </div>
  );
}
