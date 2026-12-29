export interface CollegeEvent {
  id: string;
  name: string;
  date: string;
  time: string;
  venue: string;
  extraDetail: string;
}

export interface CourseExamTopic {
  course: string;
  examDate: string;
  subject: string;
  topics: string;
}

export interface CatalogCourse {
  name: string;
  focusAreas: string;
  subjects: CourseExamTopic[];
}

export interface CollegeCatalog {
  sourceFile: string;
  courses: CatalogCourse[];
  events: CollegeEvent[];
}

export interface StudyPlanBlock {
  subject: string;
  topic: string;
  time: string;
  isBreak: boolean;
}

export interface StudyPlanDay {
  day: string;
  blocks: StudyPlanBlock[];
}

export interface StructuredStudyPlan {
  title: string;
  note: string;
  source: string;
  days: StudyPlanDay[];
}

export interface NoticeAnalysis {
  isNotice: boolean;
  title: string;
  summary: string;
  keyDates: string[];
  actionItems: string[];
  safetyNote: string;
}

export const INDIAN_LANGUAGES = [
  'Hindi',
  'Kannada',
  'Tamil',
  'Telugu',
  'Marathi',
] as const;

export type IndianLanguage = (typeof INDIAN_LANGUAGES)[number];
