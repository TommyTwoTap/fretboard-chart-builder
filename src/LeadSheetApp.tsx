import React, { useState, useRef, useEffect } from 'react';

// --- Types ---
type NoteDuration = 'whole' | 'half' | 'quarter' | 'eighth' | 'sixteenth';
type GridResolution = 4 | 8 | 16; // slots per 4/4 measure

interface RhythmEvent {
  duration: NoteDuration;
  dotted?: boolean;
  isRest?: boolean;
  tieToNext?: boolean;
}

interface MeasureSlot {
  chord?: string;
  rhythm?: RhythmEvent;
}

interface Measure {
  id: string;
  sectionLabel?: string; // e.g., "Intro", "A", "B", "Bridge"
  startRepeat?: boolean;
  endRepeat?: boolean;
  ending?: '1.' | '2.' | '';
  slots: { [subIndex: number]: MeasureSlot }; // 0..15 in 4/4 (0=beat1, 4=beat2, 8=beat3, 12=beat4)
}

interface LeadSheetDocument {
  title: string;
  composer: string;
  tempo: string;
  timeSignature: string;
  measuresPerLine: number;
  measures: Measure[];
}

// --- Constants ---
const STORAGE_KEY = 'jazz_leadsheet_autosave_v1';
const GLOBAL_QUALITIES_KEY = 'jazz_chord_generator_global_qualities_v1';
const MAX_HISTORY = 50;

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

const DEFAULT_QUALITIES = [
  '',
  'm',
  '+',
  'dim',
  'sus4',
  'sus2',
  'Δ',
  'Δ7',
  '6',
  '6/9',
  'Δ9',
  '#11',
  'Δ13',
  '7',
  '9',
  '11',
  '13',
  '7sus4',
  '6/9#11',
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
  '-6',
  '-7',
  '-Δ7',
  '-9',
  '-11',
  '-13',
  '-maj9',
  '-7b5',
  'dim7',
];

function formatChordSymbol(raw: string): string {
  if (!raw) return '';
  return raw
    .trim()
    .replace(/maj/gi, 'Δ')
    .replace(/^([A-G][#b]?)\s*M(?!\w)/, '$1Δ')
    .replace(/^([A-G][#b]?)m(?!aj)/, '$1-');
}

function createEmptyMeasure(): Measure {
  return {
    id: Math.random().toString(36).substring(2, 10),
    sectionLabel: '',
    startRepeat: false,
    endRepeat: false,
    ending: '',
    slots: {},
  };
}

// --- Icons ---
const IconPlus = () => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.2"
  >
    <line x1="12" y1="5" x2="12" y2="19" />
    <line x1="5" y1="12" x2="19" y2="12" />
  </svg>
);
const IconTrash = () => (
  <svg
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
  >
    <polyline points="3 6 5 6 21 6" />
    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
  </svg>
);
const IconSave = () => (
  <svg
    width="16"
    height="16"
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
    width="16"
    height="16"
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
    width="16"
    height="16"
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
const IconPrinter = () => (
  <svg
    width="16"
    height="16"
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
const IconUndo = () => (
  <svg
    width="16"
    height="16"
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
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
  >
    <path d="M21 7v6h-6" />
    <path d="M3 17a9 9 0 0 1 9-9 9 9 0 0 1 6 2.3L21 13" />
  </svg>
);
const IconCopy = () => (
  <svg
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
  >
    <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
  </svg>
);

// --- Rhythmic Notation SVG Renderer ---
function RhythmGlyph({
  x,
  y,
  rhythm,
  isSelected,
}: {
  x: number;
  y: number;
  rhythm: RhythmEvent;
  isSelected: boolean;
}) {
  const color = isSelected ? '#2563EB' : '#111827';

  if (rhythm.isRest) {
    if (rhythm.duration === 'whole') {
      return <rect x={x - 6} y={y - 6} width={12} height={5} fill={color} />;
    }
    if (rhythm.duration === 'half') {
      return <rect x={x - 6} y={y - 11} width={12} height={5} fill={color} />;
    }
    if (rhythm.duration === 'quarter') {
      return (
        <path
          d={`M ${x - 2} ${y - 12} L ${x + 3} ${y - 5} L ${x - 2} ${y} L ${
            x + 3
          } ${y + 6} C ${x - 1} ${y + 5}, ${x - 3} ${y + 8}, ${x + 1} ${
            y + 11
          }`}
          fill="none"
          stroke={color}
          strokeWidth="2"
          strokeLinecap="round"
        />
      );
    }
    if (rhythm.duration === 'eighth') {
      return (
        <g stroke={color} strokeWidth="1.8" fill="none">
          <circle cx={x - 2} cy={y - 4} r="2" fill={color} />
          <path
            d={`M ${x - 2} ${y - 4} Q ${x + 2} ${y - 2} ${x + 4} ${y - 6} L ${
              x - 1
            } ${y + 8}`}
          />
        </g>
      );
    }
    return (
      <g stroke={color} strokeWidth="1.7" fill="none">
        <circle cx={x - 2} cy={y - 6} r="1.8" fill={color} />
        <path
          d={`M ${x - 2} ${y - 6} Q ${x + 2} ${y - 4} ${x + 4} ${y - 8} L ${
            x - 2
          } ${y + 9}`}
        />
        <circle cx={x - 3} cy={y} r="1.8" fill={color} />
        <path d={`M ${x - 3} ${y} Q ${x + 1} ${y + 2} ${x + 3} ${y - 2}`} />
      </g>
    );
  }

  // Rhythmic Slash Notehead
  const isHollow = rhythm.duration === 'whole' || rhythm.duration === 'half';
  const hasStem = rhythm.duration !== 'whole';
  const hasFlag1 =
    rhythm.duration === 'eighth' || rhythm.duration === 'sixteenth';
  const hasFlag2 = rhythm.duration === 'sixteenth';

  return (
    <g>
      <polygon
        points={`${x - 5},${y + 4} ${x - 2},${y - 4} ${x + 5},${y - 4} ${
          x + 2
        },${y + 4}`}
        fill={isHollow ? 'white' : color}
        stroke={color}
        strokeWidth="1.8"
      />
      {hasStem && (
        <line
          x1={x + 4}
          y1={y - 3}
          x2={x + 4}
          y2={y - 24}
          stroke={color}
          strokeWidth="1.7"
        />
      )}
      {hasFlag1 && (
        <path
          d={`M ${x + 4} ${y - 24} Q ${x + 11} ${y - 19} ${x + 9} ${y - 12}`}
          fill="none"
          stroke={color}
          strokeWidth="1.8"
        />
      )}
      {hasFlag2 && (
        <path
          d={`M ${x + 4} ${y - 18} Q ${x + 11} ${y - 13} ${x + 9} ${y - 6}`}
          fill="none"
          stroke={color}
          strokeWidth="1.8"
        />
      )}
      {rhythm.dotted && <circle cx={x + 9} cy={y} r="1.8" fill={color} />}
      {rhythm.tieToNext && (
        <path
          d={`M ${x + 3} ${y + 7} Q ${x + 14} ${y + 14} ${x + 25} ${y + 7}`}
          fill="none"
          stroke={color}
          strokeWidth="1.5"
        />
      )}
    </g>
  );
}

export function LeadSheetApp() {
  const getInitialDoc = (): LeadSheetDocument => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (
          parsed &&
          Array.isArray(parsed.measures) &&
          parsed.measures.length > 0
        ) {
          return parsed;
        }
      }
    } catch (e) {
      // Ignore storage error
    }
    return {
      title: 'Untitled Lead Sheet',
      composer: '',
      tempo: '120',
      timeSignature: '4/4',
      measuresPerLine: 4,
      measures: Array.from({ length: 16 }, (_, i) => ({
        ...createEmptyMeasure(),
        sectionLabel: i === 0 ? 'A' : '',
      })),
    };
  };

  const getGlobalQualities = (): string[] => {
    try {
      const saved = localStorage.getItem(GLOBAL_QUALITIES_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {
      // Ignore
    }
    return DEFAULT_QUALITIES;
  };

  const [doc, setDoc] = useState<LeadSheetDocument>(getInitialDoc);
  const [past, setPast] = useState<LeadSheetDocument[]>([]);
  const [future, setFuture] = useState<LeadSheetDocument[]>([]);
  const [isUnsaved, setIsUnsaved] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Selection & Data-Entry Controls
  const [selectedSlot, setSelectedSlot] = useState<{
    measureId: string;
    subIndex: number;
  } | null>(() => {
    const first = getInitialDoc().measures[0];
    return first ? { measureId: first.id, subIndex: 0 } : null;
  });

  const [gridResolution, setGridResolution] = useState<GridResolution>(4); // 4 = quarter notes, 8 = eighth, 16 = sixteenth
  const [activeDuration, setActiveDuration] = useState<NoteDuration>('quarter');
  const [isDotted, setIsDotted] = useState(false);
  const [isRestMode, setIsRestMode] = useState(false);
  const [copiedMeasure, setCopiedMeasure] = useState<Measure | null>(null);
  const [showShortcutsModal, setShowShortcutsModal] = useState(false);

  // Quick Chord Builder state
  const [quickRoot, setQuickRoot] = useState('C');
  const [quickQuality, setQuickQuality] = useState('Δ7');
  const globalQualities = getGlobalQualities();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const chordInputRef = useRef<HTMLInputElement>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 2200);
  };

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(doc));
    } catch (e) {
      // Ignore
    }
  }, [doc]);

  const updateDoc = (nextDoc: LeadSheetDocument) => {
    setPast((prev) => [...prev.slice(-MAX_HISTORY + 1), doc]);
    setFuture([]);
    setDoc(nextDoc);
    setIsUnsaved(true);
  };

  const handleUndo = () => {
    if (past.length === 0) return;
    const prev = past[past.length - 1];
    setFuture((f) => [doc, ...f]);
    setPast((p) => p.slice(0, -1));
    setDoc(prev);
    setIsUnsaved(true);
  };

  const handleRedo = () => {
    if (future.length === 0) return;
    const next = future[0];
    setPast((p) => [...p, doc]);
    setFuture((f) => f.slice(1));
    setDoc(next);
    setIsUnsaved(true);
  };

  // --- Slot & Measure Mutations ---
  const setSlotChord = (
    measureId: string,
    subIndex: number,
    rawChord: string
  ) => {
    const formatted = formatChordSymbol(rawChord);
    const updatedMeasures = doc.measures.map((m) => {
      if (m.id !== measureId) return m;
      const nextSlots = { ...m.slots };
      const existing = nextSlots[subIndex] || {};
      if (!formatted && !existing.rhythm) {
        delete nextSlots[subIndex];
      } else {
        nextSlots[subIndex] = { ...existing, chord: formatted || undefined };
      }
      return { ...m, slots: nextSlots };
    });
    updateDoc({ ...doc, measures: updatedMeasures });
  };

  const toggleSlotRhythm = (measureId: string, subIndex: number) => {
    const updatedMeasures = doc.measures.map((m) => {
      if (m.id !== measureId) return m;
      const nextSlots = { ...m.slots };
      const existing = nextSlots[subIndex] || {};

      if (
        existing.rhythm &&
        existing.rhythm.duration === activeDuration &&
        Boolean(existing.rhythm.isRest) === isRestMode &&
        Boolean(existing.rhythm.dotted) === isDotted
      ) {
        // Toggle off if identical rhythm clicked again
        if (!existing.chord) {
          delete nextSlots[subIndex];
        } else {
          nextSlots[subIndex] = { ...existing, rhythm: undefined };
        }
      } else {
        nextSlots[subIndex] = {
          ...existing,
          rhythm: {
            duration: activeDuration,
            dotted: isDotted,
            isRest: isRestMode,
            tieToNext: existing.rhythm?.tieToNext || false,
          },
        };
      }
      return { ...m, slots: nextSlots };
    });
    updateDoc({ ...doc, measures: updatedMeasures });
  };

  const toggleTieOnSelected = () => {
    if (!selectedSlot) return;
    const updatedMeasures = doc.measures.map((m) => {
      if (m.id !== selectedSlot.measureId) return m;
      const existing = m.slots[selectedSlot.subIndex];
      if (!existing?.rhythm) return m;
      return {
        ...m,
        slots: {
          ...m.slots,
          [selectedSlot.subIndex]: {
            ...existing,
            rhythm: {
              ...existing.rhythm,
              tieToNext: !existing.rhythm.tieToNext,
            },
          },
        },
      };
    });
    updateDoc({ ...doc, measures: updatedMeasures });
  };

  const clearSelectedSlot = () => {
    if (!selectedSlot) return;
    const updatedMeasures = doc.measures.map((m) => {
      if (m.id !== selectedSlot.measureId) return m;
      const nextSlots = { ...m.slots };
      delete nextSlots[selectedSlot.subIndex];
      return { ...m, slots: nextSlots };
    });
    updateDoc({ ...doc, measures: updatedMeasures });
  };

  const advanceSelection = (deltaSlots: number) => {
    if (!selectedSlot || doc.measures.length === 0) return;
    const step = 16 / gridResolution; // 4 for quarter, 2 for eighth, 1 for sixteenth
    const mIdx = doc.measures.findIndex((m) => m.id === selectedSlot.measureId);
    if (mIdx === -1) return;

    let nextSub = selectedSlot.subIndex + deltaSlots * step;
    let nextMIdx = mIdx;

    while (nextSub >= 16) {
      nextSub -= 16;
      nextMIdx += 1;
    }
    while (nextSub < 0) {
      nextSub += 16;
      nextMIdx -= 1;
    }

    if (nextMIdx >= doc.measures.length) {
      // Automatically append a new line of measures when tabbing past the end
      const countToAdd = doc.measuresPerLine;
      const newMeasures = Array.from({ length: countToAdd }, () =>
        createEmptyMeasure()
      );
      const allMeasures = [...doc.measures, ...newMeasures];
      updateDoc({ ...doc, measures: allMeasures });
      setSelectedSlot({ measureId: newMeasures[0].id, subIndex: 0 });
      return;
    }

    if (nextMIdx < 0) {
      nextMIdx = 0;
      nextSub = 0;
    }

    setSelectedSlot({
      measureId: doc.measures[nextMIdx].id,
      subIndex: nextSub,
    });
  };

  // --- Measure Management ---
  const addMeasures = (count: number) => {
    const added = Array.from({ length: count }, () => createEmptyMeasure());
    updateDoc({ ...doc, measures: [...doc.measures, ...added] });
  };

  const insertMeasureAfter = (measureId: string) => {
    const idx = doc.measures.findIndex((m) => m.id === measureId);
    if (idx === -1) return;
    const newM = createEmptyMeasure();
    const next = [...doc.measures];
    next.splice(idx + 1, 0, newM);
    updateDoc({ ...doc, measures: next });
    setSelectedSlot({ measureId: newM.id, subIndex: 0 });
  };

  const deleteMeasure = (measureId: string) => {
    if (doc.measures.length <= 1) return;
    const next = doc.measures.filter((m) => m.id !== measureId);
    updateDoc({ ...doc, measures: next });
    if (selectedSlot?.measureId === measureId) {
      setSelectedSlot({ measureId: next[0].id, subIndex: 0 });
    }
  };

  const updateMeasureMeta = (measureId: string, patch: Partial<Measure>) => {
    const next = doc.measures.map((m) =>
      m.id === measureId ? { ...m, ...patch } : m
    );
    updateDoc({ ...doc, measures: next });
  };

  const copySelectedMeasure = () => {
    if (!selectedSlot) return;
    const found = doc.measures.find((m) => m.id === selectedSlot.measureId);
    if (!found) return;
    setCopiedMeasure(JSON.parse(JSON.stringify(found)));
    showToast('Measure copied');
  };

  const pasteIntoSelectedMeasure = () => {
    if (!selectedSlot || !copiedMeasure) return;
    const next = doc.measures.map((m) => {
      if (m.id !== selectedSlot.measureId) return m;
      return {
        ...m,
        slots: JSON.parse(JSON.stringify(copiedMeasure.slots)),
        startRepeat: copiedMeasure.startRepeat,
        endRepeat: copiedMeasure.endRepeat,
        ending: copiedMeasure.ending,
      };
    });
    updateDoc({ ...doc, measures: next });
    showToast('Measure pasted');
  };

  // --- Keyboard Shortcuts for Fast Entry ---
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const activeTag = document.activeElement?.tagName;
      const isInput =
        activeTag === 'INPUT' ||
        activeTag === 'TEXTAREA' ||
        activeTag === 'SELECT';

      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        if (isInput) return;
        if (e.key.toLowerCase() === 'z') {
          e.preventDefault();
          if (e.shiftKey) handleRedo();
          else handleUndo();
        } else if (e.key.toLowerCase() === 'y') {
          e.preventDefault();
          handleRedo();
        } else if (e.key.toLowerCase() === 'c') {
          e.preventDefault();
          copySelectedMeasure();
        } else if (e.key.toLowerCase() === 'v') {
          e.preventDefault();
          pasteIntoSelectedMeasure();
        }
        return;
      }

      if (isInput || !selectedSlot) return;

      if (e.key === 'ArrowRight' || e.key === 'Tab') {
        e.preventDefault();
        advanceSelection(e.shiftKey ? -1 : 1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        advanceSelection(-1);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        advanceSelection(gridResolution * doc.measuresPerLine);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        advanceSelection(-gridResolution * doc.measuresPerLine);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        chordInputRef.current?.focus();
        chordInputRef.current?.select();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        clearSelectedSlot();
      } else if (e.key === '1') {
        setActiveDuration('whole');
      } else if (e.key === '2') {
        setActiveDuration('half');
      } else if (e.key === '4') {
        setActiveDuration('quarter');
      } else if (e.key === '8') {
        setActiveDuration('eighth');
      } else if (e.key === '6') {
        setActiveDuration('sixteenth');
      } else if (e.key === '.') {
        setIsDotted((d) => !d);
      } else if (e.key.toLowerCase() === 'r') {
        setIsRestMode((r) => !r);
      } else if (e.key.toLowerCase() === 't') {
        toggleTieOnSelected();
      } else if (e.key === ' ') {
        e.preventDefault();
        toggleSlotRhythm(selectedSlot.measureId, selectedSlot.subIndex);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    doc,
    past,
    future,
    selectedSlot,
    gridResolution,
    activeDuration,
    isDotted,
    isRestMode,
    copiedMeasure,
  ]);

  // --- File Operations (iPad & Desktop Compatible) ---
  const handleNew = () => {
    if (
      isUnsaved &&
      !window.confirm(
        'Start a new lead sheet? Unsaved changes will be cleared.'
      )
    ) {
      return;
    }
    const fresh: LeadSheetDocument = {
      title: 'Untitled Lead Sheet',
      composer: '',
      tempo: '120',
      timeSignature: '4/4',
      measuresPerLine: 4,
      measures: Array.from({ length: 16 }, (_, i) => ({
        ...createEmptyMeasure(),
        sectionLabel: i === 0 ? 'A' : '',
      })),
    };
    setDoc(fresh);
    setPast([]);
    setFuture([]);
    setSelectedSlot({ measureId: fresh.measures[0].id, subIndex: 0 });
    setIsUnsaved(false);
  };

  const handleSave = () => {
    const fileName = `${
      doc.title.replace(/[^a-z0-9]/gi, '_').toLowerCase() || 'lead_sheet'
    }.json`;
    const blob = new Blob([JSON.stringify(doc, null, 2)], {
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
    showToast('Lead sheet saved');
  };

  const handleOpenFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const parsed: LeadSheetDocument = JSON.parse(
          ev.target?.result as string
        );
        if (parsed && Array.isArray(parsed.measures)) {
          setDoc(parsed);
          setPast([]);
          setFuture([]);
          setSelectedSlot(
            parsed.measures[0]
              ? { measureId: parsed.measures[0].id, subIndex: 0 }
              : null
          );
          setIsUnsaved(false);
          showToast('Lead sheet loaded');
        }
      } catch {
        alert('Invalid lead sheet JSON file.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const currentMeasure = doc.measures.find(
    (m) => m.id === selectedSlot?.measureId
  );
  const currentSlotData =
    currentMeasure && selectedSlot
      ? currentMeasure.slots[selectedSlot.subIndex]
      : undefined;

  // Visible subdivision indices based on active grid resolution (4=quarter, 8=eighth, 16=sixteenth)
  const visibleSubIndices = Array.from(
    { length: gridResolution },
    (_, i) => i * (16 / gridResolution)
  );

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900 font-sans">
      <style
        dangerouslySetInnerHTML={{
          __html: `
          @media print {
            @page { size: letter portrait; margin: 0.45in; }
            body { background: white !important; -webkit-print-color-adjust: exact; }
            .no-print { display: none !important; }
            .print-sheet { box-shadow: none !important; border: none !important; padding: 0 !important; max-width: 100% !important; }
            .measure-box { break-inside: avoid; page-break-inside: avoid; }
          }
        `,
        }}
      />

      {toastMessage && (
        <div className="no-print fixed bottom-6 right-6 z-50 bg-gray-900 text-white px-4 py-2.5 rounded-xl shadow-xl text-sm font-semibold flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
          {toastMessage}
        </div>
      )}

      {/* --- Top Header Toolbar --- */}
      <header className="no-print bg-white border-b shadow-sm px-4 py-3 sticky top-0 z-20 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Title & Undo/Redo */}
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={doc.title}
              onChange={(e) => updateDoc({ ...doc, title: e.target.value })}
              className="text-lg md:text-xl font-bold border border-transparent hover:border-gray-300 focus:border-blue-500 rounded px-2 py-1 outline-none bg-transparent"
              placeholder="Song Title"
            />
            <span
              className={`text-[10px] font-semibold px-2 py-0.5 rounded ${
                isUnsaved
                  ? 'bg-amber-100 text-amber-800'
                  : 'bg-emerald-100 text-emerald-800'
              }`}
            >
              {isUnsaved ? 'Unsaved' : 'Saved'}
            </span>
            <button
              onClick={handleUndo}
              disabled={past.length === 0}
              className="p-1.5 rounded border border-gray-300 disabled:text-gray-300 hover:bg-gray-100"
              title="Undo (Ctrl+Z)"
            >
              <IconUndo />
            </button>
            <button
              onClick={handleRedo}
              disabled={future.length === 0}
              className="p-1.5 rounded border border-gray-300 disabled:text-gray-300 hover:bg-gray-100"
              title="Redo (Ctrl+Y)"
            >
              <IconRedo />
            </button>
          </div>

          {/* File & Layout Controls */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 bg-gray-100 px-2.5 py-1.5 rounded-lg border border-gray-200 text-xs">
              <span className="font-semibold text-gray-600">
                Measures/Line:
              </span>
              <select
                value={doc.measuresPerLine}
                onChange={(e) =>
                  updateDoc({
                    ...doc,
                    measuresPerLine: parseInt(e.target.value, 10),
                  })
                }
                className="bg-white border border-gray-300 rounded px-1.5 py-0.5 font-bold outline-none"
              >
                {[1, 2, 3, 4, 6, 8].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </div>

            <button
              onClick={() => addMeasures(doc.measuresPerLine)}
              className="flex items-center gap-1 bg-blue-600 text-white px-3 py-1.5 rounded text-xs font-semibold hover:bg-blue-700"
            >
              <IconPlus /> Add Line
            </button>
            <button
              onClick={handleNew}
              className="flex items-center gap-1 bg-gray-100 border border-gray-300 px-2.5 py-1.5 rounded text-xs hover:bg-gray-200"
            >
              <IconFilePlus /> New
            </button>
            <input
              type="file"
              accept=".json"
              ref={fileInputRef}
              onChange={handleOpenFile}
              className="hidden"
            />
            <button
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-1 bg-gray-100 border border-gray-300 px-2.5 py-1.5 rounded text-xs hover:bg-gray-200"
            >
              <IconFolderOpen /> Open
            </button>
            <button
              onClick={handleSave}
              className="flex items-center gap-1 bg-blue-600 text-white px-2.5 py-1.5 rounded text-xs font-semibold hover:bg-blue-700"
            >
              <IconSave /> Save
            </button>
            <button
              onClick={() => setShowShortcutsModal(true)}
              className="bg-gray-100 border border-gray-300 px-2.5 py-1.5 rounded text-xs hover:bg-gray-200"
            >
              Keys
            </button>
            <button
              onClick={() => window.print()}
              className="flex items-center gap-1 bg-gray-800 text-white px-2.5 py-1.5 rounded text-xs hover:bg-gray-900"
            >
              <IconPrinter /> PDF
            </button>
          </div>
        </div>

        {/* --- Fast Data-Entry Bar --- */}
        <div className="flex flex-wrap items-center gap-3 bg-gray-100 p-2 rounded-xl border border-gray-200 text-xs">
          {/* Direct Chord Input */}
          <div className="flex items-center gap-1.5">
            <label className="font-bold text-gray-700">Chord (Enter):</label>
            <input
              ref={chordInputRef}
              type="text"
              value={currentSlotData?.chord || ''}
              disabled={!selectedSlot}
              onChange={(e) => {
                if (selectedSlot) {
                  setSlotChord(
                    selectedSlot.measureId,
                    selectedSlot.subIndex,
                    e.target.value
                  );
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Tab' || e.key === 'Enter') {
                  e.preventDefault();
                  (e.target as HTMLInputElement).blur();
                  advanceSelection(e.shiftKey ? -1 : 1);
                }
              }}
              placeholder="e.g. Dm7, G7alt"
              className="w-28 bg-white border border-gray-300 focus:border-blue-500 rounded px-2 py-1 font-bold text-sm outline-none"
            />
          </div>

          {/* Quick Root + Global Quality Stamp */}
          <div className="flex items-center gap-1 border-l border-gray-300 pl-3">
            <select
              value={quickRoot}
              onChange={(e) => setQuickRoot(e.target.value)}
              className="bg-white border border-gray-300 rounded px-1.5 py-1 font-semibold"
            >
              {NOTE_NAMES.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
            <select
              value={quickQuality}
              onChange={(e) => setQuickQuality(e.target.value)}
              className="bg-white border border-gray-300 rounded px-1.5 py-1 font-semibold max-w-[90px]"
            >
              {globalQualities.map((q) => (
                <option key={q} value={q}>
                  {q || 'Maj'}
                </option>
              ))}
            </select>
            <button
              onClick={() => {
                if (!selectedSlot) return;
                setSlotChord(
                  selectedSlot.measureId,
                  selectedSlot.subIndex,
                  quickRoot + quickQuality
                );
                advanceSelection(1);
              }}
              className="bg-blue-600 text-white px-2.5 py-1 rounded font-semibold hover:bg-blue-700"
              title="Insert Chord & Advance"
            >
              Stamp Chord
            </button>
          </div>

          {/* Grid Subdivision Selector */}
          <div className="flex items-center gap-1 border-l border-gray-300 pl-3">
            <span className="font-bold text-gray-700">Grid:</span>
            {(
              [
                { label: '1/4', val: 4 },
                { label: '1/8', val: 8 },
                { label: '1/16', val: 16 },
              ] as { label: string; val: GridResolution }[]
            ).map((g) => (
              <button
                key={g.val}
                onClick={() => setGridResolution(g.val)}
                className={`px-2 py-1 rounded font-bold ${
                  gridResolution === g.val
                    ? 'bg-gray-800 text-white'
                    : 'bg-white border border-gray-300 text-gray-700 hover:bg-gray-200'
                }`}
              >
                {g.label}
              </button>
            ))}
          </div>

          {/* Rhythmic Notation Palette */}
          <div className="flex items-center gap-1 border-l border-gray-300 pl-3">
            <span className="font-bold text-gray-700">Rhythm:</span>
            {(
              [
                { label: '1', dur: 'whole', title: 'Whole (Key 1)' },
                { label: '1/2', dur: 'half', title: 'Half (Key 2)' },
                { label: '1/4', dur: 'quarter', title: 'Quarter (Key 4)' },
                { label: '1/8', dur: 'eighth', title: 'Eighth (Key 8)' },
                { label: '1/16', dur: 'sixteenth', title: 'Sixteenth (Key 6)' },
              ] as { label: string; dur: NoteDuration; title: string }[]
            ).map((item) => (
              <button
                key={item.dur}
                onClick={() => setActiveDuration(item.dur)}
                title={item.title}
                className={`px-2 py-1 rounded font-bold ${
                  activeDuration === item.dur
                    ? 'bg-emerald-600 text-white'
                    : 'bg-white border border-gray-300 text-gray-700 hover:bg-gray-200'
                }`}
              >
                {item.label}
              </button>
            ))}
            <button
              onClick={() => setIsDotted((d) => !d)}
              title="Dotted (Key .)"
              className={`px-2 py-1 rounded font-bold ${
                isDotted
                  ? 'bg-amber-600 text-white'
                  : 'bg-white border border-gray-300'
              }`}
            >
              Dot
            </button>
            <button
              onClick={() => setIsRestMode((r) => !r)}
              title="Rest Mode (Key R)"
              className={`px-2 py-1 rounded font-bold ${
                isRestMode
                  ? 'bg-red-600 text-white'
                  : 'bg-white border border-gray-300'
              }`}
            >
              Rest
            </button>
            <button
              onClick={() => {
                if (selectedSlot) {
                  toggleSlotRhythm(
                    selectedSlot.measureId,
                    selectedSlot.subIndex
                  );
                }
              }}
              className="bg-emerald-700 text-white px-2.5 py-1 rounded font-semibold hover:bg-emerald-800"
              title="Place/Toggle Rhythm on Selected Beat (Spacebar)"
            >
              Place Hit
            </button>
            <button
              onClick={toggleTieOnSelected}
              className="bg-white border border-gray-300 px-2 py-1 rounded font-semibold hover:bg-gray-200"
              title="Toggle Tie (Key T)"
            >
              Tie
            </button>
          </div>

          {/* Measure Formatting Controls */}
          {currentMeasure && (
            <div className="flex items-center gap-1.5 border-l border-gray-300 pl-3 ml-auto">
              <input
                type="text"
                value={currentMeasure.sectionLabel || ''}
                onChange={(e) =>
                  updateMeasureMeta(currentMeasure.id, {
                    sectionLabel: e.target.value,
                  })
                }
                placeholder="Sec (A, B)"
                className="w-20 bg-white border border-gray-300 rounded px-1.5 py-1 text-xs font-bold"
              />
              <button
                onClick={() =>
                  updateMeasureMeta(currentMeasure.id, {
                    startRepeat: !currentMeasure.startRepeat,
                  })
                }
                className={`px-2 py-1 rounded font-mono font-bold ${
                  currentMeasure.startRepeat
                    ? 'bg-blue-600 text-white'
                    : 'bg-white border border-gray-300'
                }`}
                title="Start Repeat"
              >
                |:
              </button>
              <button
                onClick={() =>
                  updateMeasureMeta(currentMeasure.id, {
                    endRepeat: !currentMeasure.endRepeat,
                  })
                }
                className={`px-2 py-1 rounded font-mono font-bold ${
                  currentMeasure.endRepeat
                    ? 'bg-blue-600 text-white'
                    : 'bg-white border border-gray-300'
                }`}
                title="End Repeat"
              >
                :|
              </button>
              <select
                value={currentMeasure.ending || ''}
                onChange={(e) =>
                  updateMeasureMeta(currentMeasure.id, {
                    ending: e.target.value as '1.' | '2.' | '',
                  })
                }
                className="bg-white border border-gray-300 rounded px-1 py-1 font-bold"
                title="1st / 2nd Ending"
              >
                <option value="">End</option>
                <option value="1.">1.</option>
                <option value="2.">2.</option>
              </select>
              <button
                onClick={copySelectedMeasure}
                className="p-1.5 bg-white border border-gray-300 rounded hover:bg-gray-200"
                title="Copy Measure (Ctrl+C)"
              >
                <IconCopy />
              </button>
              <button
                onClick={() => insertMeasureAfter(currentMeasure.id)}
                className="p-1.5 bg-white border border-gray-300 rounded hover:bg-gray-200 text-emerald-700"
                title="Insert Measure After"
              >
                <IconPlus />
              </button>
              <button
                onClick={() => deleteMeasure(currentMeasure.id)}
                className="p-1.5 bg-white border border-gray-300 rounded hover:bg-red-50 text-red-600"
                title="Delete Measure"
              >
                <IconTrash />
              </button>
            </div>
          )}
        </div>
      </header>

      {/* --- Printable Lead Sheet Page --- */}
      <main className="print-sheet max-w-6xl mx-auto my-6 bg-white p-6 md:p-10 rounded-xl shadow-sm border border-gray-200">
        {/* Title & Composer Header */}
        <div className="flex flex-col items-center mb-6 border-b border-gray-200 pb-4">
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-center text-gray-900">
            {doc.title || 'Untitled Lead Sheet'}
          </h1>
          <div className="w-full flex justify-between items-center mt-2 text-xs text-gray-600">
            <div className="flex items-center gap-1">
              <span className="font-semibold">Tempo:</span>
              <input
                type="text"
                value={doc.tempo}
                onChange={(e) => updateDoc({ ...doc, tempo: e.target.value })}
                className="w-16 border-b border-transparent hover:border-gray-300 focus:border-blue-500 outline-none bg-transparent font-medium"
              />
            </div>
            <div className="flex items-center gap-1">
              <input
                type="text"
                value={doc.composer}
                onChange={(e) =>
                  updateDoc({ ...doc, composer: e.target.value })
                }
                placeholder="Composer / Style"
                className="text-right border-b border-transparent hover:border-gray-300 focus:border-blue-500 outline-none bg-transparent font-medium"
              />
            </div>
          </div>
        </div>

        {/* Measures Grid */}
        <div
          className="grid gap-y-6"
          style={{
            gridTemplateColumns: `repeat(${doc.measuresPerLine}, minmax(0, 1fr))`,
          }}
        >
          {doc.measures.map((measure, mIdx) => {
            const isLineStart = mIdx % doc.measuresPerLine === 0;
            const isSelectedMeasure = selectedSlot?.measureId === measure.id;

            // Render all active slots (so 16th-note hits stay visible even if user switches grid back to 1/4)
            const activeIndices = Array.from(
              new Set([
                ...visibleSubIndices,
                ...Object.keys(measure.slots).map(Number),
              ])
            ).sort((a, b) => a - b);

            return (
              <div
                key={measure.id}
                className={`measure-box relative flex flex-col justify-between pt-5 pb-2 px-1 transition-colors ${
                  isSelectedMeasure ? 'bg-blue-50/40' : ''
                }`}
              >
                {/* Section Label & Ending Bracket */}
                <div className="absolute top-0 left-1 right-1 flex items-center justify-between pointer-events-none">
                  {measure.sectionLabel ? (
                    <span className="inline-block border border-gray-800 px-1.5 py-0.2 text-xs font-extrabold leading-tight bg-white">
                      {measure.sectionLabel}
                    </span>
                  ) : (
                    <span />
                  )}

                  {measure.ending && (
                    <div className="flex-1 ml-1 border-t-2 border-l-2 border-gray-800 pl-1 text-[11px] font-bold leading-none">
                      {measure.ending}
                    </div>
                  )}
                </div>

                {/* Barlines & Repeat Dots */}
                <div
                  className={`absolute bottom-2 top-6 left-0 ${
                    isLineStart || measure.startRepeat
                      ? 'w-[2px] bg-black'
                      : 'w-[1px] bg-gray-800'
                  }`}
                />
                {measure.startRepeat && (
                  <div className="absolute left-1.5 top-11 flex flex-col gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-black" />
                    <span className="w-1.5 h-1.5 rounded-full bg-black" />
                  </div>
                )}

                <div
                  className={`absolute bottom-2 top-6 right-0 ${
                    measure.endRepeat
                      ? 'w-[3px] bg-black'
                      : 'w-[1px] bg-gray-800'
                  }`}
                />
                {measure.endRepeat && (
                  <div className="absolute right-1.5 top-11 flex flex-col gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-black" />
                    <span className="w-1.5 h-1.5 rounded-full bg-black" />
                  </div>
                )}

                {/* Vertical Alignment Columns: Chord Above + Rhythmic Staff Below */}
                <div className="relative grid grid-cols-16 w-full h-24">
                  {/* Single-Line Rhythmic Staff */}
                  <div className="absolute left-0 right-0 top-[62px] h-[1px] bg-gray-700 pointer-events-none" />

                  {activeIndices.map((subIdx) => {
                    const slot = measure.slots[subIdx];
                    const isSlotSelected =
                      selectedSlot?.measureId === measure.id &&
                      selectedSlot?.subIndex === subIdx;
                    const leftPercent = (subIdx / 16) * 100;
                    const widthPercent = (16 / gridResolution / 16) * 100;

                    return (
                      <div
                        key={subIdx}
                        onClick={() => {
                          setSelectedSlot({
                            measureId: measure.id,
                            subIndex: subIdx,
                          });
                        }}
                        onDoubleClick={() => {
                          setSelectedSlot({
                            measureId: measure.id,
                            subIndex: subIdx,
                          });
                          setTimeout(() => {
                            chordInputRef.current?.focus();
                            chordInputRef.current?.select();
                          }, 10);
                        }}
                        style={{
                          left: `${leftPercent}%`,
                          width: `${Math.max(widthPercent, 6.25)}%`,
                        }}
                        className={`absolute top-0 bottom-0 flex flex-col items-start pl-1 cursor-pointer rounded transition-colors ${
                          isSlotSelected
                            ? 'bg-blue-100/80 ring-1 ring-blue-400 z-10'
                            : 'hover:bg-gray-100/70'
                        }`}
                      >
                        {/* Chord Symbol Directly Above Beat/Subdivision */}
                        <div className="h-7 flex items-end pb-0.5 whitespace-nowrap">
                          {slot?.chord ? (
                            <span className="font-bold text-sm md:text-base tracking-tight text-gray-900">
                              {slot.chord}
                            </span>
                          ) : (
                            isSlotSelected && (
                              <span className="no-print text-[10px] text-blue-400 font-semibold">
                                +
                              </span>
                            )
                          )}
                        </div>

                        {/* Rhythmic Notation Vertically Aligned Below Chord */}
                        <div className="flex-1 w-full flex items-center">
                          {slot?.rhythm && (
                            <svg
                              width="32"
                              height="48"
                              className="overflow-visible"
                            >
                              <RhythmGlyph
                                x={10}
                                y={28}
                                rhythm={slot.rhythm}
                                isSelected={isSlotSelected}
                              />
                            </svg>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </main>

      {/* --- Keyboard Shortcuts Modal --- */}
      {showShortcutsModal && (
        <div className="no-print fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-xl max-w-md w-full p-6">
            <div className="flex justify-between items-center border-b pb-3 mb-4">
              <h2 className="text-lg font-bold">Lead Sheet Data-Entry Keys</h2>
              <button
                onClick={() => setShowShortcutsModal(false)}
                className="text-gray-400 hover:text-gray-700 text-xl font-bold"
              >
                &times;
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="bg-gray-50 p-2.5 rounded border">
                <span className="font-bold block">Edit / Commit Chord</span>
                <kbd className="font-mono">Enter / Tab</kbd>
              </div>
              <div className="bg-gray-50 p-2.5 rounded border">
                <span className="font-bold block">Move Beat / Line</span>
                <kbd className="font-mono">Arrow Keys</kbd>
              </div>
              <div className="bg-gray-50 p-2.5 rounded border">
                <span className="font-bold block">Toggle Rhythm Hit</span>
                <kbd className="font-mono">Spacebar</kbd>
              </div>
              <div className="bg-gray-50 p-2.5 rounded border">
                <span className="font-bold block">Note Durations</span>
                <kbd className="font-mono">1, 2, 4, 8, 6</kbd>
              </div>
              <div className="bg-gray-50 p-2.5 rounded border">
                <span className="font-bold block">Dot / Rest / Tie</span>
                <kbd className="font-mono">. / R / T</kbd>
              </div>
              <div className="bg-gray-50 p-2.5 rounded border">
                <span className="font-bold block">Clear Beat</span>
                <kbd className="font-mono">Delete / Backspace</kbd>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default LeadSheetApp;
