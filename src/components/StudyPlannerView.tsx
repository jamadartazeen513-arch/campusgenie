import { type FormEvent, useEffect, useRef, useState } from 'react';
import { AlertCircle, BookOpen, CalendarRange, Loader2, RotateCcw } from 'lucide-react';
import { buildApiUrl } from '../lib/api';
import type { CatalogCourse, StructuredStudyPlan } from '../lib/types';

interface StudyPlannerViewProps {
  courses: CatalogCourse[];
  ready: boolean;
}

export function StudyPlannerView({ courses, ready }: StudyPlannerViewProps) {
  const [selectedCourse, setSelectedCourse] = useState(courses[0]?.name ?? '');
  const [selectedSubjects, setSelectedSubjects] = useState<string[]>(
    courses[0]?.subjects[0] ? [courses[0].subjects[0].subject] : []
  );
  const [daysLeft, setDaysLeft] = useState(3);
  const [hoursPerDay, setHoursPerDay] = useState(3);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [plan, setPlan] = useState<StructuredStudyPlan | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!selectedCourse && courses.length > 0) {
      setSelectedCourse(courses[0].name);
      setSelectedSubjects(
        courses[0].subjects[0] ? [courses[0].subjects[0].subject] : []
      );
    }
  }, [courses, selectedCourse]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setInterval(() => {
      setCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(t);
  }, [cooldown]);

  const currentCourse = courses.find((c) => c.name === selectedCourse);

  function handleCourseChange(nextCourseName: string) {
    setSelectedCourse(nextCourseName);
    const nextCourse = courses.find((c) => c.name === nextCourseName);
    setSelectedSubjects(nextCourse?.subjects.map((s) => s.subject).slice(0, 1) ?? []);
    setError('');
  }

  function toggleSubject(subjectName: string) {
    setSelectedSubjects((prev) =>
      prev.includes(subjectName)
        ? prev.filter((s) => s !== subjectName)
        : [...prev, subjectName]
    );
  }

  async function generatePlan(e?: FormEvent) {
    e?.preventDefault();
    if (loading || cooldown > 0 || !ready) return;
    if (!selectedCourse || selectedSubjects.length === 0) {
      setError('Please pick a course and at least one subject.');
      return;
    }

    setLoading(true);
    setError('');
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const timeoutId = window.setTimeout(() => controller.abort(), 35000);

    try {
      const res = await fetch(buildApiUrl('/api/study-planner'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          course: selectedCourse,
          subjects: selectedSubjects,
          daysLeft,
          hoursPerDay,
        }),
        signal: controller.signal,
      });
      const data = (await res.json().catch(() => null)) as {
        plan?: StructuredStudyPlan;
        error?: string;
        retryAfterSeconds?: number;
      } | null;

      if (!res.ok || !data?.plan) {
        setError(data?.error || 'Could not generate a study plan right now.');
        if (typeof data?.retryAfterSeconds === 'number') {
          setCooldown(Math.min(Math.max(data.retryAfterSeconds, 2), 30));
        }
        return;
      }

      setPlan(data.plan);
    } catch (err) {
      const isAbort = err instanceof DOMException && err.name === 'AbortError';
      setError(
        isAbort
          ? 'Study planner request timed out. Please try again.'
          : 'Network error: Could not reach the study planner. Please try again.'
      );
      setCooldown(3);
    } finally {
      window.clearTimeout(timeoutId);
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-[820px] space-y-6">
      <div className="space-y-1">
        <h2 className="font-display text-[22px] font-bold tracking-tight text-[#141A23]">
          Study Planner
        </h2>
        <p className="text-[14px] text-[#525E70]">
          Build a structured day-by-day timetable with breaks using only the sample
          syllabus topics in the attached college file.
        </p>
      </div>

      <form
        onSubmit={generatePlan}
        className="space-y-5 rounded-2xl border border-[#E2E6ED] bg-white p-5"
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="space-y-1.5">
            <label htmlFor="planner-course" className="block text-[13px] font-medium text-[#334155]">
              Course
            </label>
            <select
              id="planner-course"
              value={selectedCourse}
              onChange={(e) => handleCourseChange(e.target.value)}
              disabled={!ready || courses.length === 0}
              className="h-10 w-full rounded-lg border border-[#CBD3DF] bg-[#FAFBFD] px-3 text-[14px] text-[#141A23] focus:border-[#1D3557] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1D3557]/15"
            >
              {courses.map((c) => (
                <option key={c.name} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="planner-days" className="block text-[13px] font-medium text-[#334155]">
              Days before exam
            </label>
            <input
              id="planner-days"
              type="number"
              min={1}
              max={14}
              value={daysLeft}
              onChange={(e) => setDaysLeft(Math.min(14, Math.max(1, Number(e.target.value) || 1)))}
              className="h-10 w-full rounded-lg border border-[#CBD3DF] bg-[#FAFBFD] px-3 text-[14px] tabular-nums text-[#141A23] focus:border-[#1D3557] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1D3557]/15"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="planner-hours" className="block text-[13px] font-medium text-[#334155]">
              Hours per day
            </label>
            <input
              id="planner-hours"
              type="number"
              min={1}
              max={10}
              value={hoursPerDay}
              onChange={(e) => setHoursPerDay(Math.min(10, Math.max(1, Number(e.target.value) || 1)))}
              className="h-10 w-full rounded-lg border border-[#CBD3DF] bg-[#FAFBFD] px-3 text-[14px] tabular-nums text-[#141A23] focus:border-[#1D3557] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1D3557]/15"
            />
          </div>
        </div>

        <fieldset className="space-y-2">
          <legend className="text-[13px] font-medium text-[#334155]">
            Sample subjects to include
          </legend>
          <div className="flex flex-wrap gap-2">
            {(currentCourse?.subjects ?? []).map((subj) => {
              const checked = selectedSubjects.includes(subj.subject);
              return (
                <button
                  key={subj.subject}
                  type="button"
                  onClick={() => toggleSubject(subj.subject)}
                  aria-pressed={checked}
                  className={`min-h-[38px] rounded-lg border px-3 py-1.5 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D3557] ${
                    checked
                      ? 'border-[#1D3557] bg-[#1D3557] text-white'
                      : 'border-[#CBD3DF] bg-white text-[#1E293B] hover:bg-[#F3F5F8]'
                  }`}
                >
                  {subj.subject}
                </button>
              );
            })}
          </div>
        </fieldset>

        {error && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#F1C7C7] bg-[#FEF6F6] px-4 py-3 text-[13.5px] text-[#7A271A]"
          >
            <span className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 text-[#B42318]" aria-hidden="true" />
              {error}
            </span>
            <button
              type="button"
              onClick={() => void generatePlan()}
              disabled={loading || cooldown > 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6B5B5] bg-white px-3 py-1 text-[12.5px] font-medium text-[#7A271A] hover:bg-[#FDF2F2] disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              {cooldown > 0 ? `Retry in ${cooldown}s` : 'Retry'}
            </button>
          </div>
        )}

        <div className="flex items-center justify-between gap-3 pt-1">
          <p className="text-[12px] text-[#64748B]">
            Returns structured JSON rendered as a study timetable with breaks.
          </p>
          <button
            type="submit"
            disabled={loading || cooldown > 0 || !ready || selectedSubjects.length === 0}
            className="inline-flex h-10 shrink-0 items-center gap-2 rounded-xl bg-[#1D3557] px-4 text-[14px] font-semibold text-white transition-colors hover:bg-[#152842] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D3557] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>Building plan…</span>
              </>
            ) : (
              <>
                <CalendarRange className="h-4 w-4" aria-hidden="true" />
                <span>Generate timetable</span>
              </>
            )}
          </button>
        </div>
      </form>

      {plan && (
        <section
          aria-label="Generated study timetable"
          className="space-y-4 rounded-2xl border border-[#E2E6ED] bg-white p-5"
        >
          <div className="space-y-1">
            <h3 className="font-display text-[18px] font-bold text-[#141A23]">
              {plan.title}
            </h3>
            <p className="text-[13.5px] text-[#525E70]">{plan.note}</p>
          </div>

          <div className="campus-scroll overflow-x-auto rounded-lg border border-[#E2E6ED]">
            <table className="w-full min-w-[460px] border-collapse text-left text-[13.5px]">
              <thead className="bg-[#F3F5F8] text-[#334155]">
                <tr>
                  <th className="border-b border-[#E2E6ED] px-3.5 py-2.5 font-semibold whitespace-nowrap">
                    Day
                  </th>
                  <th className="border-b border-[#E2E6ED] px-3.5 py-2.5 font-semibold whitespace-nowrap">
                    Subject
                  </th>
                  <th className="border-b border-[#E2E6ED] px-3.5 py-2.5 font-semibold">
                    Topic
                  </th>
                  <th className="border-b border-[#E2E6ED] px-3.5 py-2.5 font-semibold whitespace-nowrap">
                    Time
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF1F5] bg-white">
                {plan.days.flatMap((dayItem, dIdx) =>
                  dayItem.blocks.map((block, bIdx) => (
                    <tr
                      key={`${dIdx}-${bIdx}`}
                      className={block.isBreak ? 'bg-[#F8FAFC]' : undefined}
                    >
                      <td className="px-3.5 py-2.5 align-top font-medium tabular-nums text-[#141A23] whitespace-nowrap">
                        {dayItem.day}
                      </td>
                      <td className="px-3.5 py-2.5 align-top text-[#1E293B]">
                        {block.subject}
                      </td>
                      <td className="px-3.5 py-2.5 align-top text-[#334155]">
                        {block.topic}
                      </td>
                      <td className="px-3.5 py-2.5 align-top tabular-nums text-[#334155] whitespace-nowrap">
                        {block.time}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="flex items-center gap-1.5 border-t border-[#EEF1F5] pt-3 text-[12.5px] font-medium text-[#525E70]">
            <BookOpen className="h-3.5 w-3.5 shrink-0 text-[#64748B]" aria-hidden="true" />
            <span>{plan.source}</span>
          </div>
        </section>
      )}
    </div>
  );
}
