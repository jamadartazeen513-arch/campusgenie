export const APP_NAME = 'CampusGenie';
export const COLLEGE_NAME = 'ABC College of Engineering, Bengaluru';

export const DEMO_NOTE =
  'Demo chatbot — college information shown here is sample data.';

export const FIRST_MESSAGE =
  'Hi! Main CampusGenie hu, ABC College ka tumhara campus dost. Courses, exams, events, library, fees, transport aur campus life ke baare mein kuch bhi pucho!';

export const UNAVAILABLE_MESSAGE =
  'Sorry, ye information mere paas nahi hai. Please college office se confirm kar lo.';

export const UNAVAILABLE_MESSAGE_EN =
  'Sorry, I don’t have this information in the college document. Please confirm with the college office.';

export const UNAVAILABLE_MESSAGE_HI =
  'माफ़ कीजिए, यह जानकारी मेरे पास नहीं है। कृपया कॉलेज ऑफिस से पुष्टि करें।';

export const UNAVAILABLE_MESSAGES: readonly string[] = [
  UNAVAILABLE_MESSAGE,
  UNAVAILABLE_MESSAGE_EN,
  UNAVAILABLE_MESSAGE_HI,
];

export const SAMPLE_QUESTIONS: readonly string[] = [
  'BCA ke exams kab hain?',
  'BBA ke sample subjects kya hain?',
  'Is week college events kaun se hain?',
  'Library ka time kya hai?',
  'Mere liye study plan banao',
];

export const DATA_COVERAGE: readonly string[] = [
  'College hours & principal',
  'Sample courses & subjects',
  'Exam dates & syllabus topics',
  'Fees & sample holidays',
  'Events & weekly clubs',
  'Class timetable (partial)',
  'Library, hostel & bus info',
  'Study planner helper',
];
