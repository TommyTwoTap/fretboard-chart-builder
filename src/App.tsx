import React, { useState, useRef, useEffect } from 'react';
import { HelpModal } from './HelpModal';


// --- Types ---
type Shape = 'circle' | 'x' | 'square' | 'triangle' | 'star';
type StringStatus = 'O' | 'X' | '';

interface Note {
  string: number;
  fret: number;
  shape: Shape;
}

interface Chord {
  id: string;
  name: string;
  startFret: number;
  numFrets: number;
  notes: Note[];
  openStrings: { [key: number]: StringStatus };
}

interface ChordSection {
  id: string;
  label: string;
  notes: string;
  chords: Chord[];
}

interface DocumentState {
  documentName: string;
  sections: ChordSection[];
  chordQualities: string[];
}

interface LegacyDocumentState {
  documentName?: string;
  chords?: Chord[];
  sections?: ChordSection[];
  chordQualities?: string[];
}

interface DragTarget {
  sectionId: string;
  index: number;
}

// --- Constants & Decoupled Dictionaries ---
const NOTE_NAMES = [
  'C',
  'C#',
  'Db',
  'D',
  'D#',
  'Eb',
  'E',
  'F',
  'F#',
  'Gb',
  'G',
  'G#',
  'Ab',
  'A',
  'A#',
  'Bb',
  'B',
];

const CATEGORIZED_QUALITIES: { category: string; qualities: string[] }[] = [
  {
    category: 'Triads & Basic',
    qualities: ['', 'm', '+', 'dim', 'sus4', 'sus2'],
  },
  {
    category: 'Major & Extended',
    qualities: ['Δ', 'Δ7', '6', '6/9', 'Δ9', '#11', 'Δ13'],
  },
  {
    category: 'Dominant & Extensions',
    qualities: ['7', '9', '11', '13', '7sus4', '6/9#11'],
  },
  {
    category: 'Altered Dominant',
    qualities: [
      '7b9',
      '7#9',
      '7b13',
      '7#5',
      '7b5',
      '7b9b5',
      '7#9#5',
      '7#9b5',
      '13b9',
      '13#11',
      '7alt',
    ],
  },
  {
    category: 'Minor Family',
    qualities: ['-6', '-7', '-Δ7', '-9', '-11', '-13', '-maj9'],
  },
  { category: 'Diminished & Half-Diminished', qualities: ['-7b5', 'dim7'] },
];

const DEFAULT_QUALITIES = CATEGORIZED_QUALITIES.flatMap(
  (group) => group.qualities
);

// --- Pitch Calculation & Audio Helpers ---
const OPEN_MIDI: Record<number, number> = {
  6: 40,
  5: 45,
  4: 50,
  3: 55,
  2: 59,
  1: 64,
};

let sharedAudioCtx: AudioContext | null = null;
let sharedMasterGain: GainNode | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioContextClass =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioContextClass) return null;

  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new AudioContextClass();
    sharedMasterGain = sharedAudioCtx.createGain();
    sharedMasterGain.gain.setValueAtTime(0.35, sharedAudioCtx.currentTime);
    sharedMasterGain.connect(sharedAudioCtx.destination);
  }
  if (!sharedMasterGain) {
    sharedMasterGain = sharedAudioCtx.createGain();
    sharedMasterGain.gain.setValueAtTime(0.35, sharedAudioCtx.currentTime);
    sharedMasterGain.connect(sharedAudioCtx.destination);
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume();
  }
  return sharedAudioCtx;
}

function createId(): string {
  return Math.random().toString(36).substring(2, 11);
}

function cloneChordWithNewId(chord: Chord): Chord {
  return {
    id: createId(),
    name: chord.name ?? '',
    startFret: chord.startFret ?? 1,
    numFrets: chord.numFrets ?? 5,
    notes: Array.isArray(chord.notes)
      ? chord.notes.map((n) => ({
          string: n.string,
          fret: n.fret,
          shape: n.shape,
        }))
      : [],
    openStrings: chord.openStrings ? { ...chord.openStrings } : {},
  };
}

function makeEmptyChord(startFret = 1, numFrets = 5): Chord {
  return {
    id: createId(),
    name: '',
    startFret,
    numFrets,
    notes: [],
    openStrings: {},
  };
}

function makeSection(
  label = 'Section A',
  notes = '',
  chords: Chord[] = [makeEmptyChord(1, 5)]
): ChordSection {
  return {
    id: createId(),
    label,
    notes,
    chords,
  };
}

function normalizeSections(data: LegacyDocumentState): ChordSection[] {
  if (Array.isArray(data.sections) && data.sections.length > 0) {
    return data.sections.map((sec, idx) => ({
      id: sec.id || createId(),
      label: sec.label ?? `Section ${idx + 1}`,
      notes: sec.notes ?? '',
      chords: Array.isArray(sec.chords) ? sec.chords : [],
    }));
  }
  if (Array.isArray(data.chords) && data.chords.length > 0) {
    return [makeSection('Main Section', '', data.chords)];
  }
  return [makeSection('Section A', '', [makeEmptyChord(1, 5)])];
}

function extractImportedChords(data: LegacyDocumentState): Chord[] {
  const rawChords: Chord[] = [];
  if (Array.isArray(data.sections)) {
    data.sections.forEach((sec) => {
      if (Array.isArray(sec.chords)) {
        sec.chords.forEach((c) => rawChords.push(cloneChordWithNewId(c)));
      }
    });
  }
  if (Array.isArray(data.chords)) {
    data.chords.forEach((c) => rawChords.push(cloneChordWithNewId(c)));
  }
  return rawChords;
}

function playNoteTone(stringNum: number, fret: number) {
  try {
    const ctx = getAudioContext();
    if (!ctx || !sharedMasterGain) return;

    const midi = OPEN_MIDI[stringNum] + fret;
    const freq = 440 * Math.pow(2, (midi - 69) / 12);
    const now = ctx.currentTime;

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();

    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(freq, now);

    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(freq * 2, now);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1200, now);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.2, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.9);

    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(gain);
    gain.connect(sharedMasterGain);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.9);
    osc2.stop(now + 0.9);

    osc1.onended = () => {
      osc1.disconnect();
      osc2.disconnect();
      filter.disconnect();
      gain.disconnect();
    };
  } catch (e) {
    // Audio context prevented before gesture
  }
}

// --- Icons ---
const IconCircle = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="#2563EB"
    strokeWidth="2.5"
  >
    <circle cx="12" cy="12" r="10" />
  </svg>
);
const IconX = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="#DC2626"
    strokeWidth="2.5"
  >
    <line x1="18" y1="6" x2="6" y2="18" />
    <line x1="6" y1="6" x2="18" y2="18" />
  </svg>
);
const IconSquare = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="#059669"
    strokeWidth="2.5"
  >
    <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
  </svg>
);
const IconTriangle = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="#7C3AED"
    strokeWidth="2.5"
  >
    <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
  </svg>
);
const IconStar = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="#D97706"
    strokeWidth="2.5"
  >
    <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
  </svg>
);

const IconPlus = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
  >
    <line x1="12" y1="5" x2="12" y2="19" />
    <line x1="5" y1="12" x2="19" y2="12" />
  </svg>
);
const IconPrinter = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
  >
    <polyline points="6 9 6 2 18 2 18 9" />
    <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
    <rect x="6" y="14" width="12" height="8" />
  </svg>
);
const IconTrash = () => (
  <svg
    width="15"
    height="15"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
  >
    <polyline points="3 6 5 6 21 6" />
    <path d="M19 6v14a2 2 0 0 1-2-2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
    <line x1="10" y1="11" x2="10" y2="17" />
    <line x1="14" y1="11" x2="14" y2="17" />
  </svg>
);
const IconSave = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
  >
    <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
    <polyline points="17 21 17 13 7 13 7 21" />
    <polyline points="7 3 7 8 15 8" />
  </svg>
);
const IconFolderOpen = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
  >
    <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
  </svg>
);
const IconFileImport = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
  >
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
    <polyline points="14 2 14 8 20 8" />
    <line x1="12" y1="11" x2="12" y2="17" />
    <polyline points="9 14 12 17 15 14" />
  </svg>
);
const IconFolder = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
  >
    <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
  </svg>
);
const IconFilePlus = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
  >
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
    <polyline points="14 2 14 8 20 8" />
    <line x1="12" y1="18" x2="12" y2="12" />
    <line x1="9" y1="15" x2="15" y2="15" />
  </svg>
);
const IconImage = () => (
  <svg
    width="15"
    height="15"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
  >
    <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
    <circle cx="8.5" cy="8.5" r="1.5" />
    <polyline points="21 15 16 10 5 21" />
  </svg>
);
const IconBook = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
  >
    <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
    <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
  </svg>
);
const IconPlay = () => (
  <svg
    width="15"
    height="15"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.5"
  >
    <polygon points="5 3 19 12 5 21 5 3" />
  </svg>
);
const IconUndo = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
  >
    <path d="M3 7v6h6" />
    <path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13" />
  </svg>
);
const IconRedo = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
  >
    <path d="M21 7v6h-6" />
    <path d="M3 17a9 9 0 0 1 9-9 9 9 0 0 1 6 2.3L21 13" />
  </svg>
);
const IconChevronDown = () => (
  <svg
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
  >
    <polyline points="6 9 12 15 18 9" />
  </svg>
);
const IconArrowLeft = () => (
  <svg
    width="15"
    height="15"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
  >
    <polyline points="15 18 9 12 15 6" />
  </svg>
);
const IconArrowRight = () => (
  <svg
    width="15"
    height="15"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
  >
    <polyline points="9 18 15 12 9 6" />
  </svg>
);
const IconCopy = () => (
  <svg
    width="15"
    height="15"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
  >
    <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
  </svg>
);
const IconCopyEnd = () => (
  <svg
    width="15"
    height="15"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
  >
    <rect x="3" y="5" width="11" height="14" rx="2" />
    <polyline points="17 9 20 12 17 15" />
    <line x1="22" y1="5" x2="22" y2="19" />
  </svg>
);
const IconPasteVoicing = () => (
  <svg
    width="15"
    height="15"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
  >
    <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
    <rect x="8" y="2" width="8" height="4" rx="1" ry="1" />
  </svg>
);
const IconSliders = () => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
  >
    <line x1="4" y1="21" x2="4" y2="14" />
    <line x1="4" y1="10" x2="4" y2="3" />
    <line x1="12" y1="21" x2="12" y2="12" />
    <line x1="12" y1="8" x2="12" y2="3" />
    <line x1="20" y1="21" x2="20" y2="16" />
    <line x1="20" y1="12" x2="20" y2="3" />
    <line x1="1" y1="14" x2="7" y2="14" />
    <line x1="9" y1="8" x2="15" y2="8" />
    <line x1="17" y1="16" x2="23" y2="16" />
  </svg>
);
const IconGrip = () => (
  <svg
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
  >
    <circle cx="9" cy="6" r="1.2" fill="currentColor" />
    <circle cx="15" cy="6" r="1.2" fill="currentColor" />
    <circle cx="9" cy="12" r="1.2" fill="currentColor" />
    <circle cx="15" cy="12" r="1.2" fill="currentColor" />
    <circle cx="9" cy="18" r="1.2" fill="currentColor" />
    <circle cx="15" cy="18" r="1.2" fill="currentColor" />
  </svg>
);

const SHAPES: Shape[] = ['circle', 'x', 'square', 'triangle', 'star'];
const MAX_HISTORY = 50;
const STORAGE_KEY = 'jazz_chord_generator_autosave_v1';
const GLOBAL_QUALITIES_KEY = 'jazz_chord_generator_global_qualities_v1';
const SHAPE_ORDER: Record<Shape, number> = {
  circle: 1,
  x: 2,
  square: 3,
  triangle: 4,
  star: 5,
};

function formatChordName(name: string): string {
  if (!name) return '';
  return name.replace(/maj/gi, 'Δ').replace(/^([A-G][#b]?)\s*M(?!\w)/, '$1Δ');
}

export function App(_props: { name?: string }) {
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const supportsDirectoryPicker =
    typeof window !== 'undefined' && 'showDirectoryPicker' in window;

  const getInitialGlobalQualities = (): string[] => {
    try {
      const globalSaved = localStorage.getItem(GLOBAL_QUALITIES_KEY);
      if (globalSaved) {
        const parsed = JSON.parse(globalSaved);
        if (Array.isArray(parsed)) return parsed;
      }
      const docSaved = localStorage.getItem(STORAGE_KEY);
      if (docSaved) {
        const parsedDoc = JSON.parse(docSaved);
        if (Array.isArray(parsedDoc?.chordQualities)) {
          return parsedDoc.chordQualities;
        }
      }
    } catch (e) {
      // Storage error
    }
    return DEFAULT_QUALITIES;
  };

  const getInitialState = (): DocumentState => {
    const initialQualities = getInitialGlobalQualities();
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed: LegacyDocumentState = JSON.parse(saved);
        if (
          parsed &&
          (Array.isArray(parsed.sections) || Array.isArray(parsed.chords))
        ) {
          return {
            documentName: parsed.documentName || 'untitled chords document',
            sections: normalizeSections(parsed),
            chordQualities: initialQualities,
          };
        }
      }
    } catch (e) {
      // Storage error
    }
    return {
      documentName: 'untitled chords document',
      sections: [makeSection('Section A', '', [makeEmptyChord(1, 5)])],
      chordQualities: initialQualities,
    };
  };

  const initial = getInitialState();

  const [documentName, setDocumentName] = useState(initial.documentName);
  const [currentShape, setCurrentShape] = useState<Shape>('circle');
  const [sections, setSections] = useState<ChordSection[]>(initial.sections);
  const [chordQualities, setChordQualities] = useState<string[]>(
    initial.chordQualities
  );
  const [selectedChordId, setSelectedChordId] = useState<string | null>(null);
  const [showChordControls, setShowChordControls] = useState<boolean>(true);

  const [draggedChordId, setDraggedChordId] = useState<string | null>(null);
  const [dragTarget, setDragTarget] = useState<DragTarget | null>(null);

  const [copiedVoicing, setCopiedVoicing] = useState<{
    notes: Note[];
    openStrings: { [key: number]: StringStatus };
    startFret: number;
    numFrets: number;
  } | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const [past, setPast] = useState<DocumentState[]>([]);
  const [future, setFuture] = useState<DocumentState[]>([]);

  const [activeModal, setActiveModal] = useState<
    'none' | 'qualities' | 'shortcuts' | 'technical'
  >('none');
  const [isRefMenuOpen, setIsRefMenuOpen] = useState(false);
  const [newQualityInput, setNewQualityInput] = useState('');
  const [qualitySearchQuery, setQualitySearchQuery] = useState('');

  const [fileHandle, setFileHandle] = useState<any>(null);
  const [targetFolderHandle, setTargetFolderHandle] = useState<any>(null);
  const [folderName, setFolderName] = useState<string | null>(null);
  const [isUnsaved, setIsUnsaved] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const importFileInputRef = useRef<HTMLInputElement>(null);
  const refMenuRef = useRef<HTMLDivElement>(null);
  const keyDownHandlerRef = useRef<(e: KeyboardEvent) => void>(() => {});
  const playbackTimersRef = useRef<number[]>([]);
  const chordNameInputRefs = useRef<Record<string, HTMLTextAreaElement | null>>(
    {}
  );

  const clearPlaybackTimers = () => {
    playbackTimersRef.current.forEach((timerId) =>
      window.clearTimeout(timerId)
    );
    playbackTimersRef.current = [];
  };

  useEffect(() => {
    return () => clearPlaybackTimers();
  }, []);

  const allChords = sections.flatMap((sec) => sec.chords);
  const customQualities = chordQualities.filter(
    (q) => !DEFAULT_QUALITIES.includes(q)
  );

  const focusChordNameById = (chordId: string) => {
    setSelectedChordId(chordId);
    window.requestAnimationFrame(() => {
      const el = chordNameInputRefs.current[chordId];
      if (el) {
        el.focus();
        el.select();
      }
    });
  };

  const handleTabFromChordName = (chordId: string, shiftKey: boolean) => {
    const currentIndex = allChords.findIndex((c) => c.id === chordId);
    if (currentIndex === -1) return;

    if (!shiftKey && currentIndex === allChords.length - 1) {
      const containingSection =
        sections.find((sec) => sec.chords.some((c) => c.id === chordId)) ||
        sections[sections.length - 1];
      if (!containingSection) return;

      const lastChord =
        containingSection.chords[containingSection.chords.length - 1];
      const newChord = makeEmptyChord(lastChord ? lastChord.startFret : 1, 5);
      const updatedSections = sections.map((sec) =>
        sec.id === containingSection.id
          ? { ...sec, chords: [...sec.chords, newChord] }
          : sec
      );

      recordState(documentName, updatedSections, chordQualities);
      focusChordNameById(newChord.id);
      return;
    }

    if (allChords.length <= 1) return;
    const step = shiftKey ? -1 : 1;
    const nextIndex =
      (currentIndex + step + allChords.length) % allChords.length;
    focusChordNameById(allChords[nextIndex].id);
  };

  const showToast = (message: string) => {
    setToastMessage(message);
    setTimeout(() => {
      setToastMessage(null);
    }, 2500);
  };

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        refMenuRef.current &&
        !refMenuRef.current.contains(e.target as Node)
      ) {
        setIsRefMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(
        GLOBAL_QUALITIES_KEY,
        JSON.stringify(chordQualities)
      );
    } catch (e) {
      // Storage error
    }
  }, [chordQualities]);

  useEffect(() => {
    try {
      const stateToSave: DocumentState = {
        documentName,
        sections,
        chordQualities,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(stateToSave));
    } catch (e) {
      // Storage error
    }
  }, [documentName, sections, chordQualities]);

  const recordState = (
    newDocName: string,
    newSections: ChordSection[],
    newQualities: string[]
  ) => {
    const currentState: DocumentState = {
      documentName,
      sections,
      chordQualities,
    };
    setPast((prev) => [...prev.slice(-MAX_HISTORY + 1), currentState]);
    setFuture([]);
    setDocumentName(newDocName);
    setSections(newSections);
    setChordQualities(newQualities);
    setIsUnsaved(true);
  };

  const handleUndo = () => {
    if (past.length === 0) return;
    const previous = past[past.length - 1];
    const newPast = past.slice(0, past.length - 1);
    const currentState: DocumentState = {
      documentName,
      sections,
      chordQualities,
    };

    setFuture((prev) => [currentState, ...prev]);
    setPast(newPast);
    setDocumentName(previous.documentName);
    setSections(previous.sections);
    setChordQualities(previous.chordQualities);
    setIsUnsaved(true);
  };

  const handleRedo = () => {
    if (future.length === 0) return;
    const next = future[0];
    const newFuture = future.slice(1);
    const currentState: DocumentState = {
      documentName,
      sections,
      chordQualities,
    };

    setPast((prev) => [...prev, currentState]);
    setFuture(newFuture);
    setDocumentName(next.documentName);
    setSections(next.sections);
    setChordQualities(next.chordQualities);
    setIsUnsaved(true);
  };

  const moveChordToPosition = (
    sourceChordId: string,
    destSectionId: string,
    destIndex: number
  ) => {
    let sourceSectionId: string | null = null;
    let sourceIndex = -1;
    let movedChord: Chord | null = null;

    sections.forEach((sec, sIdx) => {
      const cIdx = sec.chords.findIndex((c) => c.id === sourceChordId);
      if (cIdx !== -1) {
        sourceSectionId = sec.id;
        sourceIndex = cIdx;
        movedChord = sec.chords[cIdx];
        void sIdx;
      }
    });

    if (!movedChord || !sourceSectionId) return;

    const clampedDestIndex = Math.max(0, destIndex);
    if (
      sourceSectionId === destSectionId &&
      (sourceIndex === clampedDestIndex || sourceIndex + 1 === clampedDestIndex)
    ) {
      return;
    }

    const updatedSections = sections.map((sec) => {
      const withoutSource =
        sec.id === sourceSectionId
          ? sec.chords.filter((c) => c.id !== sourceChordId)
          : [...sec.chords];

      if (sec.id !== destSectionId) {
        return { ...sec, chords: withoutSource };
      }

      let insertAt = Math.min(clampedDestIndex, withoutSource.length);
      if (sourceSectionId === destSectionId && sourceIndex < clampedDestIndex) {
        insertAt = Math.max(
          0,
          Math.min(clampedDestIndex - 1, withoutSource.length)
        );
      }

      const nextChords = [...withoutSource];
      nextChords.splice(insertAt, 0, movedChord!);
      return { ...sec, chords: nextChords };
    });

    recordState(documentName, updatedSections, chordQualities);
    setSelectedChordId(sourceChordId);
  };

  const clearDragState = () => {
    setDraggedChordId(null);
    setDragTarget(null);
  };

  const addSection = () => {
    const nextLetter = String.fromCharCode(65 + (sections.length % 26));
    const newSec = makeSection(`Section ${nextLetter}`, '', [
      makeEmptyChord(1, 5),
    ]);
    recordState(documentName, [...sections, newSec], chordQualities);
    setSelectedChordId(newSec.chords[0].id);
    setCurrentShape('circle');
  };

  const updateSectionMeta = (
    sectionId: string,
    patch: Partial<Pick<ChordSection, 'label' | 'notes'>>
  ) => {
    const updated = sections.map((sec) =>
      sec.id === sectionId ? { ...sec, ...patch } : sec
    );
    recordState(documentName, updated, chordQualities);
  };

  const deleteSection = (sectionId: string) => {
    if (sections.length <= 1) {
      const cleared = [makeSection('Section A', '', [makeEmptyChord(1, 5)])];
      recordState(documentName, cleared, chordQualities);
      setSelectedChordId(null);
      return;
    }
    const targetSec = sections.find((s) => s.id === sectionId);
    const removedIds = new Set(targetSec?.chords.map((c) => c.id) ?? []);
    const updated = sections.filter((sec) => sec.id !== sectionId);
    recordState(documentName, updated, chordQualities);
    if (selectedChordId && removedIds.has(selectedChordId)) {
      setSelectedChordId(null);
    }
  };

  const addChordToSection = (sectionId: string) => {
    let createdId = '';
    const updated = sections.map((sec) => {
      if (sec.id !== sectionId) return sec;
      const lastChord = sec.chords[sec.chords.length - 1];
      const defaultFret = lastChord ? lastChord.startFret : 1;
      const newChord = makeEmptyChord(defaultFret, 5);
      createdId = newChord.id;
      return { ...sec, chords: [...sec.chords, newChord] };
    });
    if (!createdId) return;
    recordState(documentName, updated, chordQualities);
    setSelectedChordId(createdId);
    setCurrentShape('circle');
  };

  const addChord = () => {
    const targetSection =
      sections.find((sec) =>
        sec.chords.some((c) => c.id === selectedChordId)
      ) || sections[sections.length - 1];
    if (targetSection) {
      addChordToSection(targetSection.id);
    } else {
      addSection();
    }
  };

  const addChordAfter = (targetId: string) => {
    let createdId = '';
    const updated = sections.map((sec) => {
      const index = sec.chords.findIndex((c) => c.id === targetId);
      if (index === -1) return sec;
      const refChord = sec.chords[index];
      const newChord = makeEmptyChord(refChord.startFret, refChord.numFrets);
      createdId = newChord.id;
      const nextChords = [...sec.chords];
      nextChords.splice(index + 1, 0, newChord);
      return { ...sec, chords: nextChords };
    });
    if (!createdId) {
      addChord();
      return;
    }
    recordState(documentName, updated, chordQualities);
    setSelectedChordId(createdId);
  };

  const duplicateChord = (targetId: string) => {
    let createdId = '';
    const updated = sections.map((sec) => {
      const index = sec.chords.findIndex((c) => c.id === targetId);
      if (index === -1) return sec;
      const source = sec.chords[index];
      const duplicated: Chord = {
        id: createId(),
        name: source.name,
        startFret: source.startFret,
        numFrets: source.numFrets,
        notes: JSON.parse(JSON.stringify(source.notes)),
        openStrings: { ...source.openStrings },
      };
      createdId = duplicated.id;
      const nextChords = [...sec.chords];
      nextChords.splice(index + 1, 0, duplicated);
      return { ...sec, chords: nextChords };
    });
    if (!createdId) return;
    recordState(documentName, updated, chordQualities);
    setSelectedChordId(createdId);
  };

  const duplicateChordToEnd = (targetId: string) => {
    const sourceSection = sections.find((sec) =>
      sec.chords.some((c) => c.id === targetId)
    );
    const source = sourceSection?.chords.find((c) => c.id === targetId);
    if (!source || !sourceSection) return;

    const duplicated: Chord = {
      id: createId(),
      name: source.name,
      startFret: source.startFret,
      numFrets: source.numFrets,
      notes: JSON.parse(JSON.stringify(source.notes)),
      openStrings: { ...source.openStrings },
    };

    const updated = sections.map((sec) =>
      sec.id === sourceSection.id
        ? { ...sec, chords: [...sec.chords, duplicated] }
        : sec
    );
    recordState(documentName, updated, chordQualities);
    setSelectedChordId(duplicated.id);
  };

  const copyVoicing = (targetId: string) => {
    const source = allChords.find((c) => c.id === targetId);
    if (!source) return;
    setCopiedVoicing({
      notes: JSON.parse(JSON.stringify(source.notes)),
      openStrings: { ...source.openStrings },
      startFret: source.startFret,
      numFrets: source.numFrets,
    });
    showToast('Voicing copied to clipboard!');
  };

  const pasteVoicing = (targetId: string) => {
    if (!copiedVoicing) return;
    const updated = sections.map((sec) => ({
      ...sec,
      chords: sec.chords.map((c) =>
        c.id === targetId
          ? {
              ...c,
              notes: JSON.parse(JSON.stringify(copiedVoicing.notes)),
              openStrings: { ...copiedVoicing.openStrings },
              startFret: copiedVoicing.startFret,
              numFrets: copiedVoicing.numFrets,
            }
          : c
      ),
    }));
    recordState(documentName, updated, chordQualities);
    showToast('Voicing pasted successfully!');
  };

  const moveChord = (targetId: string, direction: 'left' | 'right') => {
    let moved = false;
    const updated = sections.map((sec) => {
      const index = sec.chords.findIndex((c) => c.id === targetId);
      if (index === -1) return sec;
      const targetIndex = direction === 'left' ? index - 1 : index + 1;
      if (targetIndex < 0 || targetIndex >= sec.chords.length) return sec;

      const nextChords = [...sec.chords];
      const [item] = nextChords.splice(index, 1);
      nextChords.splice(targetIndex, 0, item);
      moved = true;
      return { ...sec, chords: nextChords };
    });
    if (!moved) return;
    recordState(documentName, updated, chordQualities);
    setSelectedChordId(targetId);
  };

  const deleteChord = (id: string) => {
    const updated = sections.map((sec) => ({
      ...sec,
      chords: sec.chords.filter((chord) => chord.id !== id),
    }));
    recordState(documentName, updated, chordQualities);
    if (selectedChordId === id) setSelectedChordId(null);
  };

  const updateChord = (id: string, updatedChord: Chord) => {
    const updated = sections.map((sec) => ({
      ...sec,
      chords: sec.chords.map((chord) =>
        chord.id === id ? updatedChord : chord
      ),
    }));
    recordState(documentName, updated, chordQualities);
  };

  const handleSelectFolder = async () => {
    if (!supportsDirectoryPicker) return;
    try {
      const handle = await (window as any).showDirectoryPicker();
      setTargetFolderHandle(handle);
      setFolderName(handle.name);
    } catch (err) {
      // Cancelled
    }
  };

  const handleNew = () => {
    if (isUnsaved && allChords.some((c) => c.notes.length > 0)) {
      if (
        !window.confirm(
          'You have unsaved changes. Do you want to create a new document?'
        )
      ) {
        return;
      }
    }
    setFileHandle(null);
    recordState(
      'untitled chords document',
      [makeSection('Section A', '', [makeEmptyChord(1, 5)])],
      chordQualities
    );
    setSelectedChordId(null);
    setIsUnsaved(false);
  };

  const mergeGlobalQualities = (fileQualities?: string[]) => {
    if (!Array.isArray(fileQualities)) return chordQualities;
    const extras = fileQualities.filter((q) => !chordQualities.includes(q));
    return extras.length > 0 ? [...chordQualities, ...extras] : chordQualities;
  };

  const appendImportedChords = (json: LegacyDocumentState) => {
    const importedChords = extractImportedChords(json);
    if (importedChords.length === 0) {
      showToast('No chords found in selected JSON file.');
      return;
    }

    const updatedSections =
      sections.length > 0
        ? sections.map((sec, idx) =>
            idx === sections.length - 1
              ? { ...sec, chords: [...sec.chords, ...importedChords] }
              : sec
          )
        : [makeSection('Section A', '', importedChords)];

    const mergedQualities = mergeGlobalQualities(json.chordQualities);
    recordState(documentName, updatedSections, mergedQualities);
    setSelectedChordId(importedChords[0].id);
    showToast(
      `Imported ${importedChords.length} chord${
        importedChords.length === 1 ? '' : 's'
      } to the end.`
    );
  };

  const handleImportChordsToEnd = async () => {
    if ('showOpenFilePicker' in window) {
      try {
        const [handle] = await (window as any).showOpenFilePicker({
          multiple: false,
          types: [
            {
              description: 'JSON Chord Documents',
              accept: { 'application/json': ['.json'] },
            },
          ],
          startIn: targetFolderHandle || undefined,
        });
        const file = await handle.getFile();
        const text = await file.text();
        const json: LegacyDocumentState = JSON.parse(text);
        appendImportedChords(json);
        return;
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
      }
    }
    importFileInputRef.current?.click();
  };

  const handleImportFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const json: LegacyDocumentState = JSON.parse(
          event.target?.result as string
        );
        appendImportedChords(json);
      } catch (err) {
        alert('Invalid chord document file.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleOpen = async () => {
    if ('showOpenFilePicker' in window) {
      try {
        const [handle] = await (window as any).showOpenFilePicker({
          multiple: false,
          types: [
            {
              description: 'JSON Chord Documents',
              accept: { 'application/json': ['.json'] },
            },
          ],
          startIn: targetFolderHandle || undefined,
        });
        const file = await handle.getFile();
        const text = await file.text();
        const json: LegacyDocumentState = JSON.parse(text);

        setFileHandle(handle);
        if (json.documentName || json.sections || json.chords) {
          setDocumentName(json.documentName || 'untitled chords document');
          setSections(normalizeSections(json));
          setChordQualities(mergeGlobalQualities(json.chordQualities));
          setSelectedChordId(null);
          setPast([]);
          setFuture([]);
          setIsUnsaved(false);
        }
        return;
      } catch (err) {
        // Cancelled
      }
    }
    fileInputRef.current?.click();
  };

  const handleSave = async () => {
    const data: DocumentState = { documentName, sections, chordQualities };
    const fileName = `${documentName
      .replace(/[^a-z0-9]/gi, '_')
      .toLowerCase()}.json`;

    if (fileHandle && 'createWritable' in fileHandle) {
      try {
        const options = { mode: 'readwrite' };
        if ((await fileHandle.queryPermission(options)) !== 'granted') {
          if ((await fileHandle.requestPermission(options)) !== 'granted') {
            throw new Error('Permission denied');
          }
        }
        const writable = await fileHandle.createWritable();
        await writable.write(JSON.stringify(data, null, 2));
        await writable.close();
        setIsUnsaved(false);
        return;
      } catch (err) {
        // Fall back
      }
    }

    if (targetFolderHandle) {
      try {
        const options = { mode: 'readwrite' };
        if ((await targetFolderHandle.queryPermission(options)) !== 'granted') {
          if (
            (await targetFolderHandle.requestPermission(options)) !== 'granted'
          ) {
            throw new Error('Permission denied');
          }
        }
        const handle = await targetFolderHandle.getFileHandle(fileName, {
          create: true,
        });
        setFileHandle(handle);
        const writable = await handle.createWritable();
        await writable.write(JSON.stringify(data, null, 2));
        await writable.close();
        setIsUnsaved(false);
        return;
      } catch (err) {
        // Fall back
      }
    }

    if ('showSaveFilePicker' in window) {
      try {
        const handle = await (window as any).showSaveFilePicker({
          suggestedName: fileName,
          types: [
            {
              description: 'JSON Chord Document',
              accept: { 'application/json': ['.json'] },
            },
          ],
        });
        setFileHandle(handle);
        const writable = await handle.createWritable();
        await writable.write(JSON.stringify(data, null, 2));
        await writable.close();
        setIsUnsaved(false);
        return;
      } catch (err) {
        // Cancelled
      }
    }

    const blob = new Blob([JSON.stringify(data, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setIsUnsaved(false);
  };

  const handleSaveAs = async () => {
    setFileHandle(null);
    await handleSave();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const json: LegacyDocumentState = JSON.parse(
          event.target?.result as string
        );
        if (json.documentName || json.sections || json.chords) {
          setDocumentName(json.documentName || 'untitled chords document');
          setSections(normalizeSections(json));
          setChordQualities(mergeGlobalQualities(json.chordQualities));
          setSelectedChordId(null);
          setFileHandle(null);
          setPast([]);
          setFuture([]);
          setIsUnsaved(false);
        }
      } catch (err) {
        alert('Invalid chord document file.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  keyDownHandlerRef.current = (e: KeyboardEvent) => {
    const activeTag = document.activeElement?.tagName;
    const isInputActive =
      activeTag === 'INPUT' ||
      activeTag === 'TEXTAREA' ||
      activeTag === 'SELECT';

    if ((e.ctrlKey || e.metaKey) && !e.altKey) {
      if (isInputActive) return;
      if (e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if (e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      } else if (e.key.toLowerCase() === 's') {
        e.preventDefault();
        void handleSave();
      } else if (e.key.toLowerCase() === 'o') {
        e.preventDefault();
        void handleOpen();
      } else if (e.key.toLowerCase() === 'n') {
        e.preventDefault();
        handleNew();
      } else if (e.key.toLowerCase() === 'c' && selectedChordId) {
        e.preventDefault();
        copyVoicing(selectedChordId);
      } else if (e.key.toLowerCase() === 'v' && selectedChordId) {
        e.preventDefault();
        pasteVoicing(selectedChordId);
      } else if (e.key.toLowerCase() === 'd' && selectedChordId) {
        e.preventDefault();
        if (e.shiftKey) duplicateChordToEnd(selectedChordId);
        else duplicateChord(selectedChordId);
      }
      return;
    }

    if (!isInputActive) {
      if (
        e.altKey &&
        (e.key === 'ArrowLeft' || e.key === 'ArrowRight') &&
        selectedChordId
      ) {
        e.preventDefault();
        moveChord(selectedChordId, e.key === 'ArrowLeft' ? 'left' : 'right');
        return;
      }

      if (e.key.toLowerCase() === 'i' && selectedChordId) {
        e.preventDefault();
        addChordAfter(selectedChordId);
        return;
      }

      if (['1', '2', '3', '4', '5'].includes(e.key)) {
        const index = parseInt(e.key, 10) - 1;
        if (SHAPES[index]) {
          setCurrentShape(SHAPES[index]);
          e.preventDefault();
        }
      }

      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedChordId) {
        const updated = sections.map((sec) => ({
          ...sec,
          chords: sec.chords.map((c) =>
            c.id === selectedChordId ? { ...c, notes: [], openStrings: {} } : c
          ),
        }));
        recordState(documentName, updated, chordQualities);
        e.preventDefault();
      }

      if (
        ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key) &&
        allChords.length > 0
      ) {
        e.preventDefault();
        const currentIndex = allChords.findIndex(
          (c) => c.id === selectedChordId
        );

        let cols = 8;
        if (window.innerWidth < 640) cols = 2;
        else if (window.innerWidth < 768) cols = 4;

        let nextIndex = 0;
        if (currentIndex === -1) {
          nextIndex = 0;
        } else if (e.key === 'ArrowRight') {
          nextIndex = (currentIndex + 1) % allChords.length;
        } else if (e.key === 'ArrowLeft') {
          nextIndex = (currentIndex - 1 + allChords.length) % allChords.length;
        } else if (e.key === 'ArrowDown') {
          nextIndex = currentIndex + cols;
          if (nextIndex >= allChords.length) nextIndex = allChords.length - 1;
        } else if (e.key === 'ArrowUp') {
          nextIndex = currentIndex - cols;
          if (nextIndex < 0) nextIndex = 0;
        }

        setSelectedChordId(allChords[nextIndex].id);
      }
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => keyDownHandlerRef.current(e);
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const playAllChordsSequence = () => {
    clearPlaybackTimers();
    if (allChords.length === 0) return;
    let cumulativeDelay = 0;
    const timers: number[] = [];

    allChords.forEach((chord) => {
      if (chord.notes.length === 0) return;
      const groups: Record<number, Note[]> = {};
      chord.notes.forEach((note) => {
        const rank = SHAPE_ORDER[note.shape] || 1;
        if (!groups[rank]) groups[rank] = [];
        groups[rank].push(note);
      });

      const sortedRanks = Object.keys(groups)
        .map(Number)
        .sort((a, b) => a - b);
      sortedRanks.forEach((rank, groupIndex) => {
        const delay = cumulativeDelay + groupIndex * 150;
        const timerId = window.setTimeout(() => {
          groups[rank].forEach((note) => {
            playNoteTone(note.string, note.fret);
          });
        }, delay);
        timers.push(timerId);
      });

      cumulativeDelay += sortedRanks.length * 150 + 200;
    });

    playbackTimersRef.current = timers;
  };

  const handlePrint = (e: React.MouseEvent) => {
    e.preventDefault();
    setTimeout(() => {
      window.print();
    }, 150);
  };

  const addQuality = () => {
    if (!newQualityInput.trim()) return;
    const trimmed = newQualityInput.trim();
    if (!chordQualities.includes(trimmed)) {
      const updated = [...chordQualities, trimmed];
      recordState(documentName, sections, updated);
      showToast(`Added "${trimmed}" to global chord types`);
    }
    setNewQualityInput('');
  };

  const removeQuality = (qualityToRemove: string) => {
    const updated = chordQualities.filter((q) => q !== qualityToRemove);
    recordState(documentName, sections, updated);
  };

  const matchingCustomQualities = customQualities.filter((q) =>
    q.toLowerCase().includes(qualitySearchQuery.toLowerCase())
  );

  const DropSlot = ({
    sectionId,
    index,
    stretch = false,
  }: {
    sectionId: string;
    index: number;
    stretch?: boolean;
  }) => {
    const isOver =
      draggedChordId !== null &&
      dragTarget?.sectionId === sectionId &&
      dragTarget?.index === index;

    if (!draggedChordId) return null;

    return (
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (
            dragTarget?.sectionId !== sectionId ||
            dragTarget?.index !== index
          ) {
            setDragTarget({ sectionId, index });
          }
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          const idFromData = e.dataTransfer.getData('text/plain');
          const sourceId = idFromData || draggedChordId;
          if (sourceId) {
            moveChordToPosition(sourceId, sectionId, index);
          }
          clearDragState();
        }}
        className={`no-print transition-all rounded-lg flex items-center justify-center ${
          stretch
            ? 'flex-1 min-w-[28px] min-h-[120px]'
            : 'w-4 self-stretch min-h-[120px]'
        } ${
          isOver
            ? 'bg-blue-500/20 border-2 border-dashed border-blue-600 scale-x-105'
            : 'border border-dashed border-blue-200 hover:border-blue-400 hover:bg-blue-50/50'
        }`}
        title="Drop chord here"
      >
        <div
          className={`w-1.5 rounded-full transition-all ${
            isOver ? 'h-16 bg-blue-600' : 'h-8 bg-blue-300'
          }`}
        />
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900 font-sans relative">
      <style
        dangerouslySetInnerHTML={{
          __html: `
        @media print {
          @page { size: letter; margin: 0.5in; }
          body { background: white; margin: 0; padding: 0; -webkit-print-color-adjust: exact; }
          .no-print { display: none; }
          .print-container { padding: 0; max-width: 100%; }
          .print-section { margin-bottom: 18px; break-inside: avoid; page-break-inside: avoid; }
          .print-grid {
            display: grid;
            grid-template-columns: repeat(6, minmax(0, 1fr));
            gap: 16px;
            justify-items: center;
          }
          .print-break-avoid {
            break-inside: avoid;
            page-break-inside: avoid;
            background: white;
            border: none;
            box-shadow: none;
            padding: 2px;
          }
        }
      `,
        }}
      />

      {toastMessage && (
        <div className="no-print fixed bottom-6 right-6 z-50 bg-gray-900 text-white px-5 py-3 rounded-xl shadow-2xl text-sm font-semibold flex items-center gap-2.5 transition-all duration-300 animate-bounce">
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-400"></span>
          {toastMessage}
        </div>
      )}

      <header className="no-print bg-white border-b shadow-sm p-4 flex flex-col md:flex-row gap-4 items-center justify-between sticky top-0 z-10">
        <div className="flex items-center gap-2 w-full md:w-auto max-w-sm">
          <textarea
            rows={2}
            value={documentName}
            onChange={(e) =>
              recordState(e.target.value, sections, chordQualities)
            }
            autoComplete="off"
            spellCheck={false}
            className="text-xl md:text-2xl font-bold border border-transparent hover:border-gray-300 focus:border-blue-500 focus:bg-white outline-none bg-transparent resize-none w-full overflow-hidden leading-tight py-1 px-1.5 rounded"
          />
          <div className="flex flex-col ml-1">
            <span
              className={`text-[10px] font-semibold px-1.5 py-0.5 rounded text-center ${
                isUnsaved
                  ? 'bg-amber-100 text-amber-800'
                  : 'bg-emerald-100 text-emerald-800'
              }`}
            >
              {isUnsaved ? 'Unsaved' : 'Saved'}
            </span>
          </div>
          <div className="flex gap-1 ml-2 self-start">
            <button
              onClick={handleUndo}
              disabled={past.length === 0}
              className={`p-1.5 rounded border transition-colors ${
                past.length === 0
                  ? 'text-gray-300 border-gray-200 cursor-not-allowed'
                  : 'text-gray-700 border-gray-300 hover:bg-gray-100'
              }`}
              title="Undo (Ctrl+Z)"
            >
              <IconUndo />
            </button>
            <button
              onClick={handleRedo}
              disabled={future.length === 0}
              className={`p-1.5 rounded border transition-colors ${
                future.length === 0
                  ? 'text-gray-300 border-gray-200 cursor-not-allowed'
                  : 'text-gray-700 border-gray-300 hover:bg-gray-100'
              }`}
              title="Redo (Ctrl+Y)"
            >
              <IconRedo />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1.5 bg-gray-100 p-1 rounded-lg">
          <button
            onClick={() => setCurrentShape('circle')}
            className={`p-1.5 rounded flex items-center gap-1 ${
              currentShape === 'circle'
                ? 'bg-white shadow'
                : 'hover:bg-gray-200'
            }`}
            title="1st Order (Key 1)"
          >
            <IconCircle />
            <span className="text-[11px] font-medium text-blue-600">1st</span>
          </button>
          <button
            onClick={() => setCurrentShape('x')}
            className={`p-1.5 rounded flex items-center gap-1 ${
              currentShape === 'x' ? 'bg-white shadow' : 'hover:bg-gray-200'
            }`}
            title="2nd Order (Key 2)"
          >
            <IconX />
            <span className="text-[11px] font-medium text-red-600">2nd</span>
          </button>
          <button
            onClick={() => setCurrentShape('square')}
            className={`p-1.5 rounded flex items-center gap-1 ${
              currentShape === 'square'
                ? 'bg-white shadow'
                : 'hover:bg-gray-200'
            }`}
            title="3rd Order (Key 3)"
          >
            <IconSquare />
            <span className="text-[11px] font-medium text-emerald-600">
              3rd
            </span>
          </button>
          <button
            onClick={() => setCurrentShape('triangle')}
            className={`p-1.5 rounded flex items-center gap-1 ${
              currentShape === 'triangle'
                ? 'bg-white shadow'
                : 'hover:bg-gray-200'
            }`}
            title="4th Order (Key 4)"
          >
            <IconTriangle />
            <span className="text-[11px] font-medium text-purple-600">4th</span>
          </button>
          <button
            onClick={() => setCurrentShape('star')}
            className={`p-1.5 rounded flex items-center gap-1 ${
              currentShape === 'star' ? 'bg-white shadow' : 'hover:bg-gray-200'
            }`}
            title="5th Order (Key 5)"
          >
            <IconStar />
            <span className="text-[11px] font-medium text-amber-600">5th</span>
          </button>
        </div>

        <div className="flex gap-2 flex-wrap items-center justify-end">
          <button
            onClick={() => setShowChordControls((prev) => !prev)}
            className={`flex items-center gap-1.5 border px-3 py-2 rounded text-sm font-medium transition-colors ${
              showChordControls
                ? 'bg-blue-50 border-blue-300 text-blue-800 hover:bg-blue-100'
                : 'bg-gray-100 border-gray-300 text-gray-700 hover:bg-gray-200'
            }`}
            title="Show or hide controls on each chord diagram"
          >
            <IconSliders />
            {showChordControls ? 'Hide Controls' : 'Show Controls'}
          </button>

          {allChords.length > 0 &&
            allChords.some((c) => c.notes.length > 0) && (
              <button
                onClick={playAllChordsSequence}
                className="flex items-center gap-1.5 bg-emerald-600 text-white px-3 py-2 rounded text-sm font-semibold hover:bg-emerald-700 transition-colors"
                title="Play All Chords in Sequence"
              >
                <IconPlay /> Play All
              </button>
            )}
          {supportsDirectoryPicker && (
            <button
              onClick={handleSelectFolder}
              className={`flex items-center gap-1.5 border px-3 py-2 rounded text-sm transition-colors ${
                folderName
                  ? 'bg-green-50 border-green-300 text-green-700'
                  : 'bg-gray-100 border-gray-300 text-gray-800 hover:bg-gray-200'
              }`}
              title={
                folderName
                  ? `Target Folder: ${folderName}`
                  : 'Select Target Folder'
              }
            >
              <IconFolder /> {folderName ? folderName : 'Set Folder'}
            </button>
          )}
          <button
            onClick={handleNew}
            className="flex items-center gap-1.5 bg-gray-100 text-gray-800 border border-gray-300 px-3 py-2 rounded text-sm hover:bg-gray-200 transition-colors"
            title="New Document (Ctrl+N)"
          >
            <IconFilePlus /> New
          </button>
          <input
            type="file"
            accept=".json"
            ref={fileInputRef}
            onChange={handleFileChange}
            className="hidden"
          />
          <button
            onClick={handleOpen}
            className="flex items-center gap-1.5 bg-gray-100 text-gray-800 border border-gray-300 px-3 py-2 rounded text-sm hover:bg-gray-200 transition-colors"
            title="Open Document (Ctrl+O)"
          >
            <IconFolderOpen /> Open
          </button>
          <input
            type="file"
            accept=".json"
            ref={importFileInputRef}
            onChange={handleImportFileChange}
            className="hidden"
          />
          <button
            onClick={handleImportChordsToEnd}
            className="flex items-center gap-1.5 bg-teal-50 text-teal-800 border border-teal-300 px-3 py-2 rounded text-sm font-medium hover:bg-teal-100 transition-colors"
            title="Open a JSON file and append its chords to the end"
          >
            <IconFileImport /> Import Chords
          </button>
          <button
            onClick={handleSave}
            className="flex items-center gap-1.5 bg-blue-600 text-white px-3 py-2 rounded text-sm font-semibold hover:bg-blue-700 transition-colors"
            title="Save Document (Ctrl+S)"
          >
            <IconSave /> Save
          </button>
          <button
            onClick={handleSaveAs}
            className="flex items-center gap-1.5 bg-gray-100 text-gray-800 border border-gray-300 px-3 py-2 rounded text-sm hover:bg-gray-200 transition-colors"
            title="Save As..."
          >
            Save As
          </button>

          <div className="relative" ref={refMenuRef}>
            <button
              onClick={() => setIsRefMenuOpen(!isRefMenuOpen)}
              className="flex items-center gap-1.5 bg-gray-100 text-gray-800 border border-gray-300 px-3 py-2 rounded text-sm hover:bg-gray-200 transition-colors"
            >
              <IconBook /> Reference <IconChevronDown />
            </button>
            {isRefMenuOpen && (
              <div className="absolute right-0 mt-2 w-56 bg-white border border-gray-200 rounded-xl shadow-xl z-50 py-1 overflow-hidden">
                <button
                  onClick={() => {
                    setActiveModal('qualities');
                    setIsRefMenuOpen(false);
                  }}
                  className="w-full text-left px-4 py-2.5 text-sm text-gray-700 hover:bg-gray-50 flex items-center gap-2 font-medium"
                >
                  <span className="w-2 h-2 rounded-full bg-blue-600"></span>
                  Chord Types
                </button>
                <button
                  onClick={() => {
                    setActiveModal('shortcuts');
                    setIsRefMenuOpen(false);
                  }}
                  className="w-full text-left px-4 py-2.5 text-sm text-gray-700 hover:bg-gray-50 flex items-center gap-2 font-medium"
                >
                  <span className="w-2 h-2 rounded-full bg-emerald-600"></span>
                  Keyboard Shortcuts
                </button>
                <button
                  onClick={() => {
                    setActiveModal('technical');
                    setIsRefMenuOpen(false);
                  }}
                  className="w-full text-left px-4 py-2.5 text-sm text-gray-700 hover:bg-gray-50 flex items-center gap-2 font-medium border-t border-gray-100"
                >
                  <span className="w-2 h-2 rounded-full bg-purple-600"></span>
                  Technical Description & Uses
                </button>
              </div>
            )}
          </div>

          <button
            onClick={addSection}
            className="flex items-center gap-1.5 bg-indigo-600 text-white px-3 py-2 rounded text-sm font-semibold hover:bg-indigo-700 transition-colors"
            title="Add a new chord section with label and notes"
          >
            <IconPlus /> Section
          </button>
          <button
            onClick={addChord}
            className="flex items-center gap-1.5 bg-blue-600 text-white px-3 py-2 rounded text-sm font-semibold hover:bg-blue-700 transition-colors"
            title="Add chord to active or last section"
          >
            <IconPlus /> Add
          </button>
          <button
            onClick={handlePrint}
            className="flex items-center gap-1.5 bg-gray-800 text-white px-3 py-2 rounded text-sm hover:bg-gray-900 transition-colors"
          >
            <IconPrinter /> PDF
          </button>
        </div>
      </header>

      {activeModal === 'qualities' && (
        <div className="no-print fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full overflow-hidden flex flex-col max-h-[85vh]">
            <div className="p-6 border-b flex justify-between items-center bg-gray-50">
              <div className="flex items-center gap-2">
                <IconBook />
                <h2 className="text-xl font-bold text-gray-900">
                  Master Chord Qualities Reference
                </h2>
              </div>
              <button
                onClick={() => {
                  setActiveModal('none');
                  setQualitySearchQuery('');
                }}
                className="text-gray-400 hover:text-gray-700 font-bold text-xl px-2"
              >
                &times;
              </button>
            </div>
            <div className="p-6 overflow-y-auto flex-1 flex flex-col gap-6">
              <div>
                <p className="text-xs text-gray-500 mb-4">
                  Chord qualities are organized by harmonic family and saved
                  globally across all documents on this device.
                </p>

                <div className="mb-4">
                  <input
                    type="search"
                    placeholder="Search chord qualities..."
                    value={qualitySearchQuery}
                    onChange={(e) => setQualitySearchQuery(e.target.value)}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm outline-none focus:border-blue-500"
                  />
                </div>

                <div className="space-y-4 mb-6">
                  {matchingCustomQualities.length > 0 && (
                    <div className="border-b border-gray-100 pb-3">
                      <h3 className="text-xs font-bold text-blue-600 uppercase tracking-wider mb-2">
                        Custom
                      </h3>
                      <div className="flex flex-wrap gap-2">
                        {matchingCustomQualities.map((quality) => (
                          <span
                            key={quality}
                            className="inline-flex items-center gap-1.5 bg-blue-50 border border-blue-200 text-blue-900 px-3 py-1.5 rounded-lg text-sm font-medium shadow-sm"
                          >
                            {formatChordName(quality)}
                            <button
                              onClick={() => removeQuality(quality)}
                              className="text-blue-400 hover:text-red-600 font-bold text-base leading-none ml-1"
                              title="Remove quality"
                            >
                              &times;
                            </button>
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {CATEGORIZED_QUALITIES.map((group) => {
                    const matchingQualities = group.qualities.filter(
                      (q) =>
                        chordQualities.includes(q) &&
                        q
                          .toLowerCase()
                          .includes(qualitySearchQuery.toLowerCase())
                    );

                    if (matchingQualities.length === 0) return null;

                    return (
                      <div
                        key={group.category}
                        className="border-b border-gray-100 pb-3"
                      >
                        <h3 className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2">
                          {group.category}
                        </h3>
                        <div className="flex flex-wrap gap-2">
                          {matchingQualities.map((quality) => (
                            <span
                              key={quality}
                              className="inline-flex items-center gap-1.5 bg-gray-100 border border-gray-200 text-gray-800 px-3 py-1.5 rounded-lg text-sm font-medium shadow-sm"
                            >
                              {formatChordName(quality) || '(Root Only)'}
                              <button
                                onClick={() => removeQuality(quality)}
                                className="text-gray-400 hover:text-red-600 font-bold text-base leading-none ml-1"
                                title="Remove quality"
                              >
                                &times;
                              </button>
                            </span>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="bg-gray-50 p-4 rounded-xl border border-gray-200">
                  <label className="block text-xs font-bold text-gray-600 uppercase tracking-wider mb-2">
                    Add New Master Chord Quality
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="search"
                      placeholder="e.g. 7#9#5"
                      value={newQualityInput}
                      onChange={(e) => setNewQualityInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') addQuality();
                      }}
                      autoComplete="new-password"
                      spellCheck={false}
                      className="flex-1 border rounded-lg px-3 py-2 text-sm outline-none focus:border-blue-500"
                    />
                    <button
                      onClick={addQuality}
                      className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-blue-700 transition-colors"
                    >
                      Add
                    </button>
                  </div>
                </div>
              </div>
            </div>
            <div className="p-4 border-t bg-gray-50 flex justify-end">
              <button
                onClick={() => {
                  setActiveModal('none');
                  setQualitySearchQuery('');
                }}
                className="bg-gray-800 text-white px-6 py-2 rounded-lg text-sm font-semibold hover:bg-gray-900 transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {activeModal === 'shortcuts' && (
        <div className="no-print fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full overflow-hidden flex flex-col max-h-[85vh]">
            <div className="p-6 border-b flex justify-between items-center bg-gray-50">
              <div className="flex items-center gap-2">
                <IconBook />
                <h2 className="text-xl font-bold text-gray-900">
                  Keyboard Shortcuts Reference
                </h2>
              </div>
              <button
                onClick={() => setActiveModal('none')}
                className="text-gray-400 hover:text-gray-700 font-bold text-xl px-2"
              >
                &times;
              </button>
            </div>
            <div className="p-6 overflow-y-auto flex-1 flex flex-col gap-4">
              <div className="grid grid-cols-2 gap-2 text-sm">
                <div className="bg-gray-50 p-3 rounded-lg border flex flex-col justify-between">
                  <span className="font-semibold text-gray-800">
                    Next / Add Chord Name
                  </span>
                  <kbd className="bg-white border px-2 py-1 rounded text-xs w-fit shadow-sm mt-1 font-mono font-bold">
                    Tab
                  </kbd>
                </div>
                <div className="bg-gray-50 p-3 rounded-lg border flex flex-col justify-between">
                  <span className="font-semibold text-gray-800">
                    Prev Chord Name
                  </span>
                  <kbd className="bg-white border px-2 py-1 rounded text-xs w-fit shadow-sm mt-1 font-mono font-bold">
                    Shift+Tab
                  </kbd>
                </div>
                <div className="bg-gray-50 p-3 rounded-lg border flex flex-col justify-between">
                  <span className="font-semibold text-gray-800">
                    Copy Voicing
                  </span>
                  <kbd className="bg-white border px-2 py-1 rounded text-xs w-fit shadow-sm mt-1 font-mono font-bold">
                    Ctrl+C
                  </kbd>
                </div>
                <div className="bg-gray-50 p-3 rounded-lg border flex flex-col justify-between">
                  <span className="font-semibold text-gray-800">
                    Paste Voicing
                  </span>
                  <kbd className="bg-white border px-2 py-1 rounded text-xs w-fit shadow-sm mt-1 font-mono font-bold">
                    Ctrl+V
                  </kbd>
                </div>
                <div className="bg-gray-50 p-3 rounded-lg border flex flex-col justify-between">
                  <span className="font-semibold text-gray-800">
                    Duplicate Chord After
                  </span>
                  <kbd className="bg-white border px-2 py-1 rounded text-xs w-fit shadow-sm mt-1 font-mono font-bold">
                    Ctrl+D
                  </kbd>
                </div>
                <div className="bg-gray-50 p-3 rounded-lg border flex flex-col justify-between">
                  <span className="font-semibold text-gray-800">
                    Copy Chord to End
                  </span>
                  <kbd className="bg-white border px-2 py-1 rounded text-xs w-fit shadow-sm mt-1 font-mono font-bold">
                    Ctrl+Shift+D
                  </kbd>
                </div>
                <div className="bg-gray-50 p-3 rounded-lg border flex flex-col justify-between">
                  <span className="font-semibold text-gray-800">
                    Insert Chord After
                  </span>
                  <kbd className="bg-white border px-2 py-1 rounded text-xs w-fit shadow-sm mt-1 font-mono font-bold">
                    Key I
                  </kbd>
                </div>
                <div className="bg-gray-50 p-3 rounded-lg border flex flex-col justify-between">
                  <span className="font-semibold text-gray-800">
                    Move Chord Left / Right
                  </span>
                  <kbd className="bg-white border px-2 py-1 rounded text-xs w-fit shadow-sm mt-1 font-mono font-bold">
                    Alt + Arrow Keys
                  </kbd>
                </div>
                <div className="bg-gray-50 p-3 rounded-lg border flex flex-col justify-between">
                  <span className="font-semibold text-gray-800">
                    Select Note Shape 1–5
                  </span>
                  <kbd className="bg-white border px-2 py-1 rounded text-xs w-fit shadow-sm mt-1 font-mono font-bold">
                    Keys 1–5
                  </kbd>
                </div>
                <div className="bg-gray-50 p-3 rounded-lg border flex flex-col justify-between">
                  <span className="font-semibold text-gray-800">
                    Clear Active Chord
                  </span>
                  <kbd className="bg-white border px-2 py-1 rounded text-xs w-fit shadow-sm mt-1 font-mono font-bold">
                    Delete / Backspace
                  </kbd>
                </div>
                <div className="bg-gray-50 p-3 rounded-lg border flex flex-col justify-between">
                  <span className="font-semibold text-gray-800">
                    Undo / Redo
                  </span>
                  <kbd className="bg-white border px-2 py-1 rounded text-xs w-fit shadow-sm mt-1 font-mono font-bold">
                    Ctrl+Z / Ctrl+Y
                  </kbd>
                </div>
              </div>
            </div>
            <div className="p-4 border-t bg-gray-50 flex justify-end">
              <button
                onClick={() => setActiveModal('none')}
                className="bg-gray-800 text-white px-6 py-2 rounded-lg text-sm font-semibold hover:bg-gray-900 transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {activeModal === 'technical' && (
        <div className="no-print fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-xl w-full overflow-hidden flex flex-col max-h-[85vh]">
            <div className="p-6 border-b flex justify-between items-center bg-gray-50">
              <div className="flex items-center gap-2">
                <IconBook />
                <h2 className="text-xl font-bold text-gray-900">
                  Technical Description & Basic Uses
                </h2>
              </div>
              <button
                onClick={() => setActiveModal('none')}
                className="text-gray-400 hover:text-gray-700 font-bold text-xl px-2"
              >
                &times;
              </button>
            </div>
            <div className="p-6 overflow-y-auto flex-1 flex flex-col gap-6 text-sm text-gray-700 leading-relaxed">
              <p>
                React / TypeScript chord chart generator with real-time audio
                synthesis, local persistence, and high-resolution export for
                ForScore.
              </p>
            </div>
            <div className="p-4 border-t bg-gray-50 flex justify-end">
              <button
                onClick={() => setActiveModal('none')}
                className="bg-gray-800 text-white px-6 py-2 rounded-lg text-sm font-semibold hover:bg-gray-900 transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    
      <button
        onClick={() => setIsHelpOpen(true)}
        className="print:hidden rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
      >
        ? Help / About
      </button>


      <main className="print-container max-w-7xl mx-auto p-4 md:p-8 space-y-6">
        <h1 className="hidden print:block text-center text-[22px] font-bold mb-5 text-black">
          {documentName}
        </h1>

        {sections.map((section, sectionIndex) => (
          <section
            key={section.id}
            onDragOver={(e) => {
              if (!draggedChordId) return;
              e.preventDefault();
            }}
            onDrop={(e) => {
              if (!draggedChordId) return;
              e.preventDefault();
              const idFromData = e.dataTransfer.getData('text/plain');
              const sourceId = idFromData || draggedChordId;
              const targetIdx =
                dragTarget?.sectionId === section.id
                  ? dragTarget.index
                  : section.chords.length;
              if (sourceId) {
                moveChordToPosition(sourceId, section.id, targetIdx);
              }
              clearDragState();
            }}
            className="print-section bg-white border border-gray-200 rounded-xl p-4 shadow-sm space-y-3"
          >
            <div className="flex flex-col md:flex-row md:items-start justify-between gap-3 border-b border-gray-100 pb-3">
              <div className="flex-1 space-y-2">
                <div className="flex items-center gap-2">
                  <span className="no-print text-[11px] font-bold uppercase tracking-wider text-indigo-600 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded">
                    Section {sectionIndex + 1}
                  </span>
                  <input
                    type="text"
                    value={section.label}
                    onChange={(e) =>
                      updateSectionMeta(section.id, { label: e.target.value })
                    }
                    placeholder="Section label (e.g. A Section, Bridge, Turnaround)"
                    className="text-base font-bold text-gray-900 bg-transparent border border-transparent hover:border-gray-300 focus:border-indigo-500 focus:bg-white rounded px-2 py-0.5 outline-none flex-1"
                  />
                </div>

                <textarea
                  rows={2}
                  value={section.notes}
                  onChange={(e) =>
                    updateSectionMeta(section.id, { notes: e.target.value })
                  }
                  placeholder="Section notes (voice leading, scale choices, feel, dynamics)..."
                  className={`w-full text-xs text-gray-700 bg-gray-50 border border-gray-200 focus:border-indigo-500 focus:bg-white rounded-lg px-2.5 py-1.5 outline-none resize-y leading-relaxed ${
                    section.notes.trim() === '' ? 'print:hidden' : ''
                  }`}
                />
              </div>

              <div className="no-print flex items-center gap-2 shrink-0">
                <button
                  onClick={() => addChordToSection(section.id)}
                  className="flex items-center gap-1 bg-blue-50 text-blue-700 border border-blue-200 hover:bg-blue-100 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors"
                  title="Add chord to this section"
                >
                  <IconPlus /> Add Chord
                </button>
                <button
                  onClick={() => deleteSection(section.id)}
                  className="flex items-center gap-1 bg-red-50 text-red-600 border border-red-200 hover:bg-red-100 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors"
                  title="Delete section"
                >
                  <IconTrash /> Delete Section
                </button>
              </div>
            </div>

            {section.chords.length === 0 ? (
              <div
                onDragOver={(e) => {
                  if (!draggedChordId) return;
                  e.preventDefault();
                  if (
                    dragTarget?.sectionId !== section.id ||
                    dragTarget?.index !== 0
                  ) {
                    setDragTarget({ sectionId: section.id, index: 0 });
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  const idFromData = e.dataTransfer.getData('text/plain');
                  const sourceId = idFromData || draggedChordId;
                  if (sourceId) {
                    moveChordToPosition(sourceId, section.id, 0);
                  }
                  clearDragState();
                }}
                className={`no-print text-xs py-6 text-center border-2 border-dashed rounded-lg transition-colors ${
                  draggedChordId && dragTarget?.sectionId === section.id
                    ? 'border-blue-500 bg-blue-50 text-blue-700 font-semibold'
                    : 'border-gray-200 text-gray-400 italic'
                }`}
              >
                {draggedChordId
                  ? 'Drop chord here into this section'
                  : 'No chords in this section yet. Click "Add Chord" to insert one.'}
              </div>
            ) : (
              <div className="flex flex-wrap items-stretch gap-1 print:grid print:grid-cols-6 print:gap-4 print:justify-items-center">
                <DropSlot sectionId={section.id} index={0} />
                {section.chords.map((chord, index) => (
                  <React.Fragment key={chord.id}>
                    <div className="w-[155px] sm:w-[148px] flex">
                      <ChordDiagram
                        chord={chord}
                        chordIndex={index}
                        currentShape={currentShape}
                        chordQualities={chordQualities}
                        customQualities={customQualities}
                        showControls={showChordControls}
                        isSelected={selectedChordId === chord.id}
                        isDragging={draggedChordId === chord.id}
                        hasCopiedVoicing={copiedVoicing !== null}
                        nameInputRef={(el) => {
                          chordNameInputRefs.current[chord.id] = el;
                        }}
                        onTabFromName={(shiftKey) =>
                          handleTabFromChordName(chord.id, shiftKey)
                        }
                        onSelect={() => setSelectedChordId(chord.id)}
                        onDragStart={(e) => {
                          e.dataTransfer.effectAllowed = 'move';
                          e.dataTransfer.setData('text/plain', chord.id);
                          setDraggedChordId(chord.id);
                        }}
                        onDragEnd={clearDragState}
                        onDropOnCard={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          const idFromData =
                            e.dataTransfer.getData('text/plain');
                          const sourceId = idFromData || draggedChordId;
                          if (sourceId && sourceId !== chord.id) {
                            const rect =
                              e.currentTarget.getBoundingClientRect();
                            const insertAfter =
                              e.clientX > rect.left + rect.width / 2;
                            moveChordToPosition(
                              sourceId,
                              section.id,
                              insertAfter ? index + 1 : index
                            );
                          }
                          clearDragState();
                        }}
                        onDragOverCard={(e) => {
                          if (!draggedChordId || draggedChordId === chord.id)
                            return;
                          e.preventDefault();
                          const rect = e.currentTarget.getBoundingClientRect();
                          const insertAfter =
                            e.clientX > rect.left + rect.width / 2;
                          const targetIdx = insertAfter ? index + 1 : index;
                          if (
                            dragTarget?.sectionId !== section.id ||
                            dragTarget?.index !== targetIdx
                          ) {
                            setDragTarget({
                              sectionId: section.id,
                              index: targetIdx,
                            });
                          }
                        }}
                        onChange={(updated) => updateChord(chord.id, updated)}
                        onDelete={() => deleteChord(chord.id)}
                        onInsertAfter={() => addChordAfter(chord.id)}
                        onDuplicate={() => duplicateChord(chord.id)}
                        onDuplicateToEnd={() => duplicateChordToEnd(chord.id)}
                        onCopyVoicing={() => copyVoicing(chord.id)}
                        onPasteVoicing={() => pasteVoicing(chord.id)}
                        onMoveLeft={() => moveChord(chord.id, 'left')}
                        onMoveRight={() => moveChord(chord.id, 'right')}
                        onSchedulePlayback={clearPlaybackTimers}
                        onRegisterTimers={(timers) => {
                          playbackTimersRef.current.push(...timers);
                        }}
                      />
                    </div>
                    <DropSlot
                      sectionId={section.id}
                      index={index + 1}
                      stretch={index === section.chords.length - 1}
                    />
                  </React.Fragment>
                ))}
              </div>
            )}
          </section>
        ))}

        <div className="no-print flex justify-center pt-1">
          <button
            onClick={addSection}
            className="flex items-center gap-1.5 bg-white text-indigo-700 border border-indigo-300 hover:bg-indigo-50 px-4 py-2 rounded-xl text-sm font-semibold shadow-sm transition-colors"
          >
            <IconPlus /> Add Section
          </button>
        </div>
      </main>
         <HelpModal isOpen={isHelpOpen} onClose={() => setIsHelpOpen(false)} />
    </div>
  );
}

function ChordDiagram({
  chord,
  chordIndex,
  currentShape,
  chordQualities,
  customQualities,
  showControls,
  isSelected,
  isDragging,
  hasCopiedVoicing,
  nameInputRef,
  onTabFromName,
  onSelect,
  onDragStart,
  onDragEnd,
  onDropOnCard,
  onDragOverCard,
  onChange,
  onDelete,
  onInsertAfter,
  onDuplicate,
  onDuplicateToEnd,
  onCopyVoicing,
  onPasteVoicing,
  onMoveLeft,
  onMoveRight,
  onSchedulePlayback,
  onRegisterTimers,
}: {
  chord: Chord;
  chordIndex: number;
  currentShape: Shape;
  chordQualities: string[];
  customQualities: string[];
  showControls: boolean;
  isSelected: boolean;
  isDragging: boolean;
  hasCopiedVoicing: boolean;
  nameInputRef: (el: HTMLTextAreaElement | null) => void;
  onTabFromName: (shiftKey: boolean) => void;
  onSelect: () => void;
  onDragStart: (e: React.DragEvent<HTMLDivElement>) => void;
  onDragEnd: () => void;
  onDropOnCard: (e: React.DragEvent<HTMLDivElement>) => void;
  onDragOverCard: (e: React.DragEvent<HTMLDivElement>) => void;
  onChange: (chord: Chord) => void;
  onDelete: () => void;
  onInsertAfter: () => void;
  onDuplicate: () => void;
  onDuplicateToEnd: () => void;
  onCopyVoicing: () => void;
  onPasteVoicing: () => void;
  onMoveLeft: () => void;
  onMoveRight: () => void;
  onSchedulePlayback: () => void;
  onRegisterTimers: (timers: number[]) => void;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [selectedRoot, setSelectedRoot] = useState('C');

  const stringSpacing = 14;
  const fretSpacing = 22;
  const topMargin = 30;
  const leftMargin = 26;

  const width = leftMargin + 5 * stringSpacing + 16;
  const height = topMargin + chord.numFrets * fretSpacing + 10;

  const defaultName = `Chord ${chordIndex + 1}`;
  const isEdited =
    chord.name.trim() !== '' && chord.name.trim() !== defaultName;

  const handleGridClick = (e: React.MouseEvent) => {
    onSelect();
    if (!svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    const stringIndex = Math.round((x - leftMargin) / stringSpacing);
    if (stringIndex < 0 || stringIndex > 5) return;
    const stringNum = 6 - stringIndex;

    if (y < topMargin) {
      const currentStatus = chord.openStrings[stringNum] || '';
      const nextStatus =
        currentStatus === '' ? 'O' : currentStatus === 'O' ? 'X' : '';
      onChange({
        ...chord,
        openStrings: { ...chord.openStrings, [stringNum]: nextStatus },
      });
      return;
    }

    const fretIndex = Math.ceil((y - topMargin) / fretSpacing);
    if (fretIndex < 1 || fretIndex > chord.numFrets) return;

    const actualFret = chord.startFret + fretIndex - 1;
    let newNotes = [...chord.notes];

    const exactMatchIndex = newNotes.findIndex(
      (n) =>
        n.string === stringNum &&
        n.fret === actualFret &&
        n.shape === currentShape
    );

    if (exactMatchIndex >= 0) {
      newNotes.splice(exactMatchIndex, 1);
    } else {
      newNotes = newNotes.filter(
        (n) => !(n.string === stringNum && n.shape === currentShape)
      );
      newNotes.push({
        string: stringNum,
        fret: actualFret,
        shape: currentShape,
      });
      playNoteTone(stringNum, actualFret);
    }

    onChange({ ...chord, notes: newNotes });
  };

  const playChordSequence = () => {
    onSchedulePlayback();
    if (chord.notes.length === 0) return;
    const groups: Record<number, Note[]> = {};
    chord.notes.forEach((note) => {
      const rank = SHAPE_ORDER[note.shape] || 1;
      if (!groups[rank]) groups[rank] = [];
      groups[rank].push(note);
    });

    const sortedRanks = Object.keys(groups)
      .map(Number)
      .sort((a, b) => a - b);
    const timers: number[] = [];

    sortedRanks.forEach((rank, groupIndex) => {
      const timerId = window.setTimeout(() => {
        groups[rank].forEach((note) => {
          playNoteTone(note.string, note.fret);
        });
      }, groupIndex * 250);
      timers.push(timerId);
    });

    onRegisterTimers(timers);
  };

  const exportAsPNG = () => {
    if (!svgRef.current) return;
    const svg = svgRef.current;

    let svgData = new XMLSerializer().serializeToString(svg);
    if (svgData.indexOf('xmlns="http://www.w3.org/2000/svg"') === -1) {
      svgData = svgData.replace(
        '<svg',
        '<svg xmlns="http://www.w3.org/2000/svg"'
      );
    }

    const img = new Image();
    const svgBlob = new Blob([svgData], {
      type: 'image/svg+xml;charset=utf-8',
    });
    const url = URL.createObjectURL(svgBlob);

    img.onload = () => {
      const canvas = document.createElement('canvas');
      const scale = 3;
      canvas.width = svg.clientWidth * scale;
      canvas.height = svg.clientHeight * scale;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.scale(scale, scale);
      ctx.drawImage(img, 0, 0);

      const pngUrl = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = pngUrl;
      a.download = `${
        chord.name.replace(/[^a-z0-9]/gi, '_').toLowerCase() || 'chord'
      }.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    };

    img.src = url;
  };

  const sortedNotes = [...chord.notes].sort(
    (a, b) => SHAPE_ORDER[a.shape] - SHAPE_ORDER[b.shape]
  );

  return (
    <div
      onClick={onSelect}
      draggable
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragOver={onDragOverCard}
      onDrop={onDropOnCard}
      className={`flex flex-col items-center bg-white p-2.5 rounded-lg shadow-sm border transition-all relative group w-full cursor-pointer print-break-avoid ${
        isDragging ? 'opacity-45 scale-95 border-blue-400' : ''
      } ${
        isSelected
          ? 'border-blue-500 ring-2 ring-blue-200'
          : 'border-gray-200 hover:border-gray-300'
      }`}
    >
      <div className="no-print w-full flex items-center justify-between mb-0.5 text-gray-400 cursor-grab active:cursor-grabbing select-none">
        <span
          className="inline-flex items-center gap-0.5 text-[10px] font-medium text-gray-400 group-hover:text-gray-600"
          title="Drag diagram to reorder or move between sections"
        >
          <IconGrip />
        </span>
        <span className="text-[10px] text-gray-400">#{chordIndex + 1}</span>
      </div>

      <div
        className="flex flex-col items-center mb-1 w-full"
        onClick={(e) => e.stopPropagation()}
      >
        <textarea
          ref={nameInputRef}
          rows={1}
          value={chord.name}
          onChange={(e) => onChange({ ...chord, name: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Tab') {
              e.preventDefault();
              onTabFromName(e.shiftKey);
            }
          }}
          onFocus={onSelect}
          autoComplete="off"
          spellCheck={false}
          className={`text-center font-bold border border-transparent hover:border-gray-200 focus:border-blue-500 focus:bg-white outline-none w-full text-xs mb-1 resize-none bg-transparent overflow-hidden leading-tight ${
            !isEdited ? 'print:hidden' : ''
          }`}
          placeholder="Chord Name"
        />

        {showControls && (
          <>
            <div className="no-print flex gap-0.5 w-full mb-1">
              <select
                value={selectedRoot}
                onChange={(e) => {
                  const newRoot = e.target.value;
                  setSelectedRoot(newRoot);
                  onChange({ ...chord, name: newRoot });
                }}
                onFocus={onSelect}
                className="text-[10px] text-gray-700 bg-gray-50 border border-gray-200 rounded px-1 py-0.5 outline-none hover:bg-gray-100 cursor-pointer w-1/2"
                title="Select Root Note"
              >
                {NOTE_NAMES.map((note) => (
                  <option key={note} value={note}>
                    {note}
                  </option>
                ))}
              </select>
              <select
                value=""
                onChange={(e) => {
                  onChange({ ...chord, name: selectedRoot + e.target.value });
                }}
                onFocus={onSelect}
                className="text-[10px] text-gray-700 bg-gray-50 border border-gray-200 rounded px-1 py-0.5 outline-none hover:bg-gray-100 cursor-pointer w-1/2"
                title="Select Chord Quality"
              >
                <option value="" disabled>
                  Type...
                </option>
                {customQualities.length > 0 && (
                  <optgroup label="Custom">
                    {customQualities.map((quality) => (
                      <option key={quality} value={quality}>
                        {quality}
                      </option>
                    ))}
                  </optgroup>
                )}
                {CATEGORIZED_QUALITIES.map((group) => (
                  <optgroup key={group.category} label={group.category}>
                    {group.qualities.map((quality) => {
                      if (!chordQualities.includes(quality)) return null;
                      return (
                        <option key={quality} value={quality}>
                          {quality || 'Major (Root Only)'}
                        </option>
                      );
                    })}
                  </optgroup>
                ))}
              </select>
            </div>

            <div className="no-print flex items-center justify-center gap-0.5 w-full py-0.5 bg-gray-50 rounded border border-gray-100 mb-1 flex-wrap">
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onMoveLeft();
                }}
                title="Move Left (Alt+Left)"
                className="p-1 text-gray-600 hover:bg-gray-200 rounded transition-colors"
              >
                <IconArrowLeft />
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onMoveRight();
                }}
                title="Move Right (Alt+Right)"
                className="p-1 text-gray-600 hover:bg-gray-200 rounded transition-colors"
              >
                <IconArrowRight />
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onCopyVoicing();
                }}
                title="Copy Voicing (Ctrl+C)"
                className="p-1 text-amber-600 hover:bg-amber-100 rounded transition-colors"
              >
                <IconCopy />
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onPasteVoicing();
                }}
                disabled={!hasCopiedVoicing}
                title={
                  hasCopiedVoicing
                    ? 'Paste Voicing (Ctrl+V)'
                    : 'No copied voicing available'
                }
                className={`p-1 rounded transition-colors ${
                  hasCopiedVoicing
                    ? 'text-violet-600 hover:bg-violet-100'
                    : 'text-gray-300 cursor-not-allowed'
                }`}
              >
                <IconPasteVoicing />
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onDuplicate();
                }}
                title="Duplicate Chord After (Ctrl+D)"
                className="p-1 text-blue-600 hover:bg-blue-100 rounded transition-colors"
              >
                <IconCopyEnd />
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onDuplicateToEnd();
                }}
                title="Copy Chord to End (Ctrl+Shift+D)"
                className="p-1 text-indigo-600 hover:bg-indigo-100 rounded transition-colors"
              >
                <IconPlus />
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onInsertAfter();
                }}
                title="Insert Chord After (Key I)"
                className="p-1 text-emerald-600 hover:bg-emerald-100 rounded transition-colors"
              >
                <IconPlus />
              </button>
              {chord.notes.length > 0 && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    playChordSequence();
                  }}
                  title="Play Chord"
                  className="p-1 text-emerald-600 hover:bg-emerald-100 rounded transition-colors"
                >
                  <IconPlay />
                </button>
              )}
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  exportAsPNG();
                }}
                title="Export PNG"
                className="p-1 text-blue-500 hover:bg-blue-100 rounded transition-colors"
              >
                <IconImage />
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onDelete();
                }}
                title="Delete Chord"
                className="p-1 text-red-500 hover:bg-red-100 rounded transition-colors"
              >
                <IconTrash />
              </button>
            </div>
          </>
        )}
      </div>

      {showControls && (
        <div
          className="no-print flex items-center gap-1 mb-1"
          onClick={(e) => e.stopPropagation()}
        >
          <label className="text-[10px] text-gray-500">Fr:</label>
          <div className="flex items-center border rounded overflow-hidden bg-white">
            <button
              type="button"
              onClick={() => {
                const newFret = Math.max(1, chord.startFret - 1);
                onChange({ ...chord, startFret: newFret });
              }}
              onFocus={onSelect}
              className="px-1.5 py-0.5 bg-gray-100 hover:bg-gray-200 text-gray-700 text-[10px] border-r select-none cursor-pointer"
            >
              -
            </button>
            <input
              type="number"
              min="1"
              max="24"
              value={chord.startFret === 0 ? 1 : chord.startFret}
              onChange={(e) =>
                onChange({
                  ...chord,
                  startFret: parseInt(e.target.value, 10) || 1,
                })
              }
              onFocus={onSelect}
              className="w-7 text-center outline-none text-[10px] [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
            />
            <button
              type="button"
              onClick={() => {
                const newFret = Math.min(24, chord.startFret + 1);
                onChange({ ...chord, startFret: newFret });
              }}
              onFocus={onSelect}
              className="px-1.5 py-0.5 bg-gray-100 hover:bg-gray-200 text-gray-700 text-[10px] border-l select-none cursor-pointer"
            >
              +
            </button>
          </div>
        </div>
      )}

      <svg
        ref={svgRef}
        width={width}
        height={height}
        onClick={handleGridClick}
        className="cursor-pointer"
        style={{ touchAction: 'none' }}
      >
        {[6, 5, 4, 3, 2, 1].map((stringNum, i) => {
          const status = chord.openStrings[stringNum];
          const x = leftMargin + i * stringSpacing;
          const y = topMargin - 12;
          if (!status) return null;
          return (
            <text
              key={'status-' + stringNum}
              x={x}
              y={y}
              fontSize="11"
              textAnchor="middle"
              fill="#374151"
              fontWeight="bold"
            >
              {status}
            </text>
          );
        })}

        {Array.from({ length: chord.numFrets + 1 }).map((_, i) => {
          const isNut = chord.startFret <= 1 && i === 0;
          return (
            <line
              key={'fret-' + i}
              x1={leftMargin}
              y1={topMargin + i * fretSpacing}
              x2={leftMargin + 5 * stringSpacing}
              y2={topMargin + i * fretSpacing}
              stroke="#000"
              strokeWidth={isNut ? 3 : 1}
            />
          );
        })}

        {Array.from({ length: 6 }).map((_, i) => (
          <line
            key={'string-' + i}
            x1={leftMargin + i * stringSpacing}
            y1={topMargin}
            x2={leftMargin + i * stringSpacing}
            y2={topMargin + chord.numFrets * fretSpacing}
            stroke="#000"
            strokeWidth="1"
          />
        ))}

        {chord.startFret > 1 && (
          <text
            x={leftMargin - 6}
            y={topMargin + fretSpacing / 2 + 4}
            fontSize="10"
            textAnchor="end"
            fontWeight="bold"
            fill="#374151"
          >
            {chord.startFret}
          </text>
        )}

        {sortedNotes.map((note, i) => {
          const relativeFret = note.fret - chord.startFret + 1;
          if (relativeFret < 1 || relativeFret > chord.numFrets) return null;

          let x = leftMargin + (6 - note.string) * stringSpacing;
          let y =
            topMargin + (relativeFret - 1) * fretSpacing + fretSpacing / 2;

          const sameSpotNotes = sortedNotes.filter(
            (n) => n.string === note.string && n.fret === note.fret
          );
          if (sameSpotNotes.length > 1) {
            const indexInSpot = sameSpotNotes.findIndex(
              (n) => n.shape === note.shape
            );
            if (indexInSpot === 1) x -= 3;
            if (indexInSpot === 2) x += 3;
            if (indexInSpot === 3) y += 3;
          }

          if (note.shape === 'circle') {
            const radius = sameSpotNotes.length > 1 ? 4 : 5;
            return (
              <circle
                key={'note-' + i}
                cx={x}
                cy={y}
                r={radius}
                fill="#2563EB"
              />
            );
          } else if (note.shape === 'x') {
            return (
              <g key={'note-' + i}>
                <line
                  x1={x - 4}
                  y1={y - 4}
                  x2={x + 4}
                  y2={y + 4}
                  stroke="#DC2626"
                  strokeWidth="2"
                />
                <line
                  x1={x + 4}
                  y1={y - 4}
                  x2={x - 4}
                  y2={y + 4}
                  stroke="#DC2626"
                  strokeWidth="2"
                />
              </g>
            );
          } else if (note.shape === 'square') {
            return (
              <rect
                key={'note-' + i}
                x={x - 5.5}
                y={y - 5.5}
                width={11}
                height={11}
                fill="none"
                stroke="#059669"
                strokeWidth="1.75"
              />
            );
          } else if (note.shape === 'triangle') {
            const size = 7;
            const points = `${x},${y - size + 1} ${x - size + 1.2},${
              y + size - 1.5
            } ${x + size - 1.2},${y + size - 1.5}`;
            return (
              <polygon
                key={'note-' + i}
                points={points}
                fill="none"
                stroke="#7C3AED"
                strokeWidth="1.75"
              />
            );
          } else if (note.shape === 'star') {
            const size = 7;
            return (
              <polygon
                key={'note-' + i}
                points={`${x},${y - size} ${x + size * 0.7},${y} ${x},${
                  y + size
                } ${x - size * 0.7},${y}`}
                fill="none"
                stroke="#D97706"
                strokeWidth="1.75"
              />
            );
          }
          return null;
        })}
      </svg>


    </div>
  );
}

export default App;
