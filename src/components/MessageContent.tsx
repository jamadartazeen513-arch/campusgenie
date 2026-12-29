import { BookOpen } from 'lucide-react';
import {
  type InlineSegment,
  parseMessageBlocks,
} from '../lib/markdownParser';

interface MessageContentProps {
  text: string;
  isUser?: boolean;
}

function renderSegments(segments: InlineSegment[], keyPrefix: string) {
  return segments.map((seg, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (seg.type) {
      case 'bold':
        return (
          <strong key={key} className="font-semibold">
            {seg.text}
          </strong>
        );
      case 'italic':
        return (
          <em key={key} className="italic">
            {seg.text}
          </em>
        );
      case 'code':
        return (
          <code
            key={key}
            className="rounded bg-[#EEF1F5] px-1.5 py-0.5 font-mono text-[0.85em] text-[#141A23]"
          >
            {seg.text}
          </code>
        );
      default:
        return <span key={key}>{seg.text}</span>;
    }
  });
}

export function MessageContent({ text, isUser = false }: MessageContentProps) {
  if (isUser) {
    return (
      <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed">
        {text}
      </p>
    );
  }

  const blocks = parseMessageBlocks(text);

  return (
    <div className="space-y-3 text-[15px] leading-relaxed text-[#141A23]">
      {blocks.map((block, index) => {
        if (block.type === 'heading') {
          return (
            <h3
              key={`h-${index}`}
              className="font-display text-[16px] font-semibold leading-snug text-[#141A23]"
            >
              {renderSegments(block.segments, `h-${index}`)}
            </h3>
          );
        }

        if (block.type === 'paragraph') {
          return (
            <p key={`p-${index}`} className="break-words">
              {renderSegments(block.segments, `p-${index}`)}
            </p>
          );
        }

        if (block.type === 'list') {
          const ListTag = block.ordered ? 'ol' : 'ul';
          return (
            <ListTag
              key={`l-${index}`}
              className={`space-y-1.5 pl-5 ${
                block.ordered ? 'list-decimal' : 'list-disc'
              } marker:text-[#64748B]`}
            >
              {block.items.map((item, itemIdx) => (
                <li key={`li-${index}-${itemIdx}`} className="break-words pl-0.5">
                  {renderSegments(item, `li-${index}-${itemIdx}`)}
                </li>
              ))}
            </ListTag>
          );
        }

        if (block.type === 'table') {
          return (
            <div
              key={`t-${index}`}
              className="campus-scroll -mx-1 overflow-x-auto rounded-lg border border-[#E2E6ED]"
            >
              <table className="w-full min-w-[420px] border-collapse text-left text-[13.5px]">
                <thead className="bg-[#F3F5F8] text-[#334155]">
                  <tr>
                    {block.headers.map((header, hIdx) => (
                      <th
                        key={`th-${index}-${hIdx}`}
                        className="border-b border-[#E2E6ED] px-3 py-2 font-semibold whitespace-nowrap"
                      >
                        {renderSegments(header, `th-${index}-${hIdx}`)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF1F5] bg-white">
                  {block.rows.map((row, rIdx) => {
                    const isBreakRow = row.some((cell) =>
                      cell.some(
                        (seg) =>
                          /\bbreak\b/i.test(seg.text) && seg.text.length <= 24
                      )
                    );
                    return (
                      <tr
                        key={`tr-${index}-${rIdx}`}
                        className={isBreakRow ? 'bg-[#F8FAFC]' : undefined}
                      >
                        {row.map((cell, cIdx) => (
                          <td
                            key={`td-${index}-${rIdx}-${cIdx}`}
                            className={`px-3 py-2 align-top text-[#1E293B] ${
                              cIdx === 0 || cIdx === row.length - 1
                                ? 'tabular-nums whitespace-nowrap'
                                : ''
                            }`}
                          >
                            {renderSegments(cell, `td-${index}-${rIdx}-${cIdx}`)}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          );
        }

        if (block.type === 'source') {
          return (
            <div
              key={`s-${index}`}
              className="flex items-center gap-1.5 border-t border-[#EEF1F5] pt-2.5 text-[12.5px] font-medium text-[#525E70]"
            >
              <BookOpen className="h-3.5 w-3.5 shrink-0 text-[#64748B]" aria-hidden="true" />
              <span>{block.text}</span>
            </div>
          );
        }

        return null;
      })}
    </div>
  );
}
