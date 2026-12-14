import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  LiveSessionState,
  Lesson,
  Question,
  LiveStudentData,
  VocabEntry,
} from '../types';
import { UnifiedPlayer } from './UnifiedPlayer';
import { InteractiveCaptions } from './InteractiveCaptions';
import { VocabPopover } from './VocabPopover';
import { getQuestionMaxPoints } from '../utils/scoring';
import { formatTipTimestampRange, normalizeTipTimestamp } from '../utils/tipTimestamps';
import {
  Users,
  Copy,
  Check,
  Bot,
  Send,
  Eye,
  HelpCircle,
  Play,
  Pause,
  RotateCcw,
  CheckCircle2,
  XCircle,
  Sparkles,
  Radio,
  BookOpen,
  Cast,
  ExternalLink,
  Sliders,
  Tv,
  Lock,
  Unlock,
  Subtitles,
  PauseCircle,
  Lightbulb,
  Image as ImageIcon,
  KeyRound,
  Video,
} from 'lucide-react';

interface LiveClassroomTeacherProps {
  lesson: Lesson;
  pin: string;
  onExit: () => void;
}

export const LiveClassroomTeacher: React.FC<LiveClassroomTeacherProps> = ({
  lesson,
  pin,
  onExit,
}) => {
  const [session, setSession] = useState<LiveSessionState | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [activeQuestion, setActiveQuestion] = useState<Question | null>(null);
  const [selectedQuestionId, setSelectedQuestionId] = useState<string>(
    lesson.questions[0]?.id || ''
  );
  const [copiedLink, setCopiedLink] = useState(false);
  const [isAddingBots, setIsAddingBots] = useState(false);
  const [pauseTrigger, setPauseTrigger] = useState(0);
  const [showCaptions, setShowCaptions] = useState(true);
  const [teacherViewMode, setTeacherViewMode] = useState<'console' | 'projector'>('console');
  const [activeVideoVocab, setActiveVideoVocab] = useState<VocabEntry | null>(null);

  const handleEndSession = async () => {
    try {
      await fetch('/api/live/end', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin }),
      });
    } catch (e) {
      console.warn('Could not cleanly end session on server:', e);
    }
    onExit();
  };

  // Poll session state every 1.5s for live student responses
  useEffect(() => {
    const fetchSession = async () => {
      try {
        const res = await fetch(`/api/live/session/${pin}`);
        if (res.ok) {
          const data = await res.json();
          setSession(data.session);
          if (data.session.currentQuestionId) {
            const found = lesson.questions.find((q) => q.id === data.session.currentQuestionId);
            if (found && activeQuestion?.id !== found.id) {
              setActiveQuestion(found);
            }
          } else if (!data.session.currentQuestionId && activeQuestion) {
            setActiveQuestion(null);
          }
        }
      } catch (e) {
        console.error('Error fetching live session:', e);
      }
    };

    fetchSession();
    const interval = setInterval(fetchSession, 1500);
    return () => clearInterval(interval);
  }, [pin, activeQuestion, lesson.questions]);

  // Sync state to server
  const updateServerState = async (updates: Partial<LiveSessionState>) => {
    try {
      await fetch('/api/live/update-state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin, ...updates }),
      });
    } catch (e) {
      console.error(e);
    }
  };

  const handleTimeUpdate = (time: number) => {
    setCurrentTime(time);
    if (Math.abs(time - (session?.currentTime || 0)) > 2) {
      updateServerState({ currentTime: time });
    }
  };

  const handleQuestionTrigger = (question: Question) => {
    if (session?.autoPauseAtCheckpoints === false) return;
    setActiveQuestion(question);
    setSelectedQuestionId(question.id);
    setPauseTrigger(Date.now());
    updateServerState({
      currentQuestionId: question.id,
      isPlaying: false,
    });
  };

  const handleSeekToQuestion = (q: Question) => {
    setActiveQuestion(q);
    setSelectedQuestionId(q.id);
    setSession((prev) =>
      prev
        ? {
            ...prev,
            currentQuestionId: q.id,
            currentTime: typeof q.timestamp === 'number' ? q.timestamp : prev.currentTime,
            isPlaying: false,
          }
        : null
    );

    if (typeof q.timestamp === 'number') {
      setCurrentTime(q.timestamp);
      updateServerState({
        currentTime: q.timestamp,
        currentQuestionId: q.id,
        isPlaying: false,
      });
      setPauseTrigger(Date.now());
    } else {
      updateServerState({
        currentQuestionId: q.id,
        isPlaying: false,
      });
    }
  };

  // Add 4 simulated students with one click
  const handleAddBots = async () => {
    setIsAddingBots(true);
    try {
      await fetch('/api/live/add-bot-students', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin, count: 4 }),
      });
      const res = await fetch(`/api/live/session/${pin}`);
      if (res.ok) {
        const data = await res.json();
        setSession(data.session);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setIsAddingBots(false);
    }
  };

  const handleResumePlayback = async () => {
    setActiveQuestion(null);
    updateServerState({ currentQuestionId: null, isPlaying: true });
  };

  // Broadcast a difficult vocabulary word to all students (pauses playback and spotlights word)
  const handleBroadcastVocab = async (vocab: VocabEntry) => {
    setPauseTrigger(Date.now());
    setSession((prev) => (prev ? { ...prev, isPlaying: false, activeVocabWord: vocab } : null));
    updateServerState({ isPlaying: false, activeVocabWord: vocab });
  };

  // Dismiss vocabulary spotlight
  const handleDismissVocabSpotlight = async () => {
    setSession((prev) => (prev ? { ...prev, activeVocabWord: null } : null));
    updateServerState({ activeVocabWord: null });
  };

  // Toggle allowing students to edit their answers after submitting
  const handleToggleAllowEditAnswer = async () => {
    const nextVal = !session?.allowEditAnswer;
    setSession((prev) => (prev ? { ...prev, allowEditAnswer: nextVal } : null));
    updateServerState({ allowEditAnswer: nextVal });
  };

  // Toggle allowing students to toggle captions on their screens (Off by default)
  const handleToggleAllowStudentCaptions = async () => {
    const current = Boolean(session?.allowStudentCaptions); // defaults to false
    const nextVal = !current;
    setSession((prev) => (prev ? { ...prev, allowStudentCaptions: nextVal } : null));
    updateServerState({ allowStudentCaptions: nextVal });
  };

  // Toggle allowing students to watch the video on their own devices with playback & speed controls
  const handleToggleAllowStudentVideo = async () => {
    const current = Boolean(session?.allowStudentVideo); // defaults to false
    const nextVal = !current;
    setSession((prev) => (prev ? { ...prev, allowStudentVideo: nextVal } : null));
    updateServerState({ allowStudentVideo: nextVal });
  };

  // Toggle whether to auto-pause the video when reaching a question checkpoint
  const handleToggleAutoPause = async () => {
    const current = session?.autoPauseAtCheckpoints !== false; // defaults to true
    const nextVal = !current;
    setSession((prev) =>
      prev
        ? {
            ...prev,
            autoPauseAtCheckpoints: nextVal,
            ...(nextVal === false && prev.currentQuestionId ? { currentQuestionId: null } : {}),
          }
        : null
    );
    if (nextVal === false) {
      setActiveQuestion(null);
    }
    updateServerState({
      autoPauseAtCheckpoints: nextVal,
      ...(nextVal === false ? { currentQuestionId: null } : {}),
    });
  };

  // Toggle revealing or hiding the answer Key for a specific question on student screens
  const handleToggleShowKey = async (questionId: string) => {
    const currentRevealed = session?.revealedKeyQuestionIds || [];
    const nextShow = !currentRevealed.includes(questionId);
    const nextList = nextShow
      ? [...currentRevealed, questionId]
      : currentRevealed.filter((id) => id !== questionId);

    setSession((prev) => (prev ? { ...prev, revealedKeyQuestionIds: nextList } : null));

    try {
      const res = await fetch('/api/live/show-key', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin, questionId, show: nextShow }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.session) setSession(data.session);
      }
    } catch (e) {
      console.error('Failed to toggle Show Key:', e);
    }
  };

  const copyRoomLink = () => {
    const url = `${window.location.origin}/?join=${pin}`;
    navigator.clipboard.writeText(url);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const studentsList: LiveStudentData[] = session ? Object.values(session.students) : [];
  const totalStudents = studentsList.length;

  const orderedQuestions = useMemo(() => {
    const general = (lesson.questions || []).filter((q) => q.timestamp == null || q.timestamp < 0);
    const timestamped = (lesson.questions || [])
      .filter((q) => typeof q.timestamp === 'number' && q.timestamp >= 0)
      .sort((a, b) => (a.timestamp as number) - (b.timestamp as number));
    return [...general, ...timestamped];
  }, [lesson.questions]);

  const inspectingQuestion =
    orderedQuestions.find((q) => q.id === selectedQuestionId) ||
    activeQuestion ||
    orderedQuestions[0];

  const formatSeconds = (sec?: number | null) => {
    if (typeof sec !== 'number') return 'Whole Video';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Top Banner: Room Code & View Switcher */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs flex items-center justify-between flex-wrap gap-4">
        <div className="flex items-center gap-4 flex-wrap">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Live Session PIN
            </div>
            <div className="flex items-center gap-2 mt-0.5">
              <span className="text-3xl font-extrabold font-mono tracking-widest text-slate-900">
                {pin}
              </span>
              <button
                onClick={copyRoomLink}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 rounded-lg text-xs font-medium transition-colors cursor-pointer"
                title="Copy student invite link"
              >
                {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedLink ? 'Copied!' : 'Copy Link'}</span>
              </button>
            </div>
          </div>

          <div className="h-10 w-px bg-slate-200 hidden sm:block" />

          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Active Lesson
            </div>
            <div className="text-sm font-bold text-slate-800 truncate max-w-xs">{lesson.title}</div>
            <div className="text-xs text-slate-500">Teacher Control Deck</div>
          </div>
        </div>

        {/* View Mode Switcher & Tools */}
        <div className="flex items-center gap-3 flex-wrap">
          {/* External Tab Link for Screen Sharing */}
          <a
            href={`/?projector=${pin}`}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1.5 px-3.5 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-xl text-xs font-bold transition-colors shadow-2xs"
            title="Opens dedicated projection screen in a new tab for sharing to Google Meet or Zoom"
          >
            <Cast className="w-4 h-4" />
            <span>Open Video Share in New Tab ↗</span>
          </a>

          {/* Internal Tab Switcher */}
          <div className="flex items-center p-1 bg-slate-100 rounded-xl text-xs font-semibold">
            <button
              type="button"
              onClick={() => setTeacherViewMode('console')}
              className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer flex items-center gap-1.5 ${
                teacherViewMode === 'console'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>Responses Console</span>
            </button>

            <button
              type="button"
              onClick={() => setTeacherViewMode('projector')}
              className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer flex items-center gap-1.5 ${
                teacherViewMode === 'projector'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Tv className="w-3.5 h-3.5" />
              <span>Screen Share View</span>
            </button>
          </div>

          {/* Teacher Option: Allow or Disallow Answer Editing */}
          <button
            type="button"
            onClick={handleToggleAllowEditAnswer}
            className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
              session?.allowEditAnswer
                ? 'bg-emerald-50 border-emerald-300 text-emerald-800 shadow-2xs'
                : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
            }`}
            title={
              session?.allowEditAnswer
                ? 'Students CAN change and edit their answers after submitting (Click to lock)'
                : 'Students CANNOT edit answers after submitting (Click to allow editing)'
            }
          >
            {session?.allowEditAnswer ? (
              <Unlock className="w-3.5 h-3.5 text-emerald-600" />
            ) : (
              <Lock className="w-3.5 h-3.5 text-slate-500" />
            )}
            <span>Edit Answers: {session?.allowEditAnswer ? 'Allowed' : 'Locked'}</span>
          </button>

          {/* Teacher Option: Allow or Disallow Student Captions (Off by default) */}
          <button
            type="button"
            onClick={handleToggleAllowStudentCaptions}
            className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
              session?.allowStudentCaptions
                ? 'bg-amber-50 border-amber-300 text-amber-900 shadow-2xs'
                : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
            }`}
            title={
              session?.allowStudentCaptions
                ? 'Students CAN toggle interactive captions on their screen (Click to turn off)'
                : 'Student captions are currently OFF (Click to allow students to view subtitles)'
            }
          >
            <Subtitles className={`w-3.5 h-3.5 ${session?.allowStudentCaptions ? 'text-amber-600' : 'text-slate-400'}`} />
            <span>Student Captions: {session?.allowStudentCaptions ? 'Allowed' : 'Off'}</span>
          </button>

          {/* Teacher Option: Allow or Disallow Student Video Playback (Off by default) */}
          <button
            type="button"
            onClick={handleToggleAllowStudentVideo}
            className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
              session?.allowStudentVideo
                ? 'bg-emerald-50 border-emerald-300 text-emerald-900 shadow-2xs'
                : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
            }`}
            title={
              session?.allowStudentVideo
                ? 'Students CAN watch the video on their own devices with playback & speed controls (Click to turn off)'
                : 'Student device video is OFF — students watch your shared screen (Click to allow student video)'
            }
          >
            <Video className={`w-3.5 h-3.5 ${session?.allowStudentVideo ? 'text-emerald-600' : 'text-slate-400'}`} />
            <span>Student Video: {session?.allowStudentVideo ? 'Allowed' : 'Off'}</span>
          </button>

          {/* Teacher Option: Auto-Pause Video at Questions */}
          <button
            type="button"
            onClick={handleToggleAutoPause}
            className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
              session?.autoPauseAtCheckpoints !== false
                ? 'bg-amber-50 border-amber-300 text-amber-900 shadow-2xs'
                : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
            }`}
            title={
              session?.autoPauseAtCheckpoints !== false
                ? 'Video auto-pauses at each question checkpoint & draws attention with "Active Now" (Click to turn OFF)'
                : 'Video plays continuously without pausing at checkpoints (Click to turn ON)'
            }
          >
            <PauseCircle className={`w-3.5 h-3.5 ${session?.autoPauseAtCheckpoints !== false ? 'text-amber-600' : 'text-slate-400'}`} />
            <span>Auto-Pause at Questions: {session?.autoPauseAtCheckpoints !== false ? 'ON' : 'OFF'}</span>
          </button>

          {totalStudents < 3 && (
            <button
              onClick={handleAddBots}
              disabled={isAddingBots}
              className="flex items-center gap-1.5 px-3 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
            >
              <Bot className="w-3.5 h-3.5 text-indigo-600" />
              <span>{isAddingBots ? 'Adding...' : '+ 4 Test Students'}</span>
            </button>
          )}

          <div className="flex items-center gap-1.5 px-3 py-2 bg-slate-100 rounded-xl text-xs font-semibold text-slate-700">
            <Users className="w-4 h-4 text-slate-500" />
            <span>{totalStudents} Connected</span>
          </div>

          <button
            onClick={handleEndSession}
            className="px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer shadow-xs"
            title="End live session and save report"
          >
            End Session
          </button>
        </div>
      </div>

      {/* VIEW MODE 1: Projector Screen Share View (In-Tab) */}
      {teacherViewMode === 'projector' && (
        <div className="bg-slate-950 border border-slate-800 rounded-2xl p-6 text-white space-y-4 shadow-xl">
          <div className="flex items-center justify-between pb-3 border-b border-slate-800">
            <div className="flex items-center gap-2">
              <Cast className="w-5 h-5 text-amber-400" />
              <span className="text-sm font-bold text-slate-100">
                Screen Share View (Share this tab via Google Meet or Zoom)
              </span>
            </div>
            <span className="text-xs text-slate-400">
              {session?.allowStudentVideo
                ? 'Students can also watch the video on their own devices (captions remain controlled by your Student Captions setting).'
                : 'Students do not see video on their devices; they follow along on this screen.'}
            </span>
          </div>

          <div className="w-full rounded-xl overflow-hidden shadow-2xl">
            <UnifiedPlayer
              mediaType={lesson.mediaType}
              mediaUrl={lesson.mediaUrl}
              duration={lesson.duration}
              trimStart={lesson.trimStart}
              trimEnd={lesson.trimEnd}
              questions={lesson.questions}
              preventSkipping={false}
              isStudent={false}
              pauseTrigger={pauseTrigger}
              captions={lesson.captions}
              difficultWords={lesson.difficultWords}
              showCaptions={showCaptions}
              autoPauseAtCheckpoints={session?.autoPauseAtCheckpoints !== false}
              onToggleCaptions={() => setShowCaptions(!showCaptions)}
              onWordClick={(vocab) => {
                setPauseTrigger(Date.now());
                updateServerState({ isPlaying: false });
                setActiveVideoVocab(vocab);
              }}
              onTimeUpdate={handleTimeUpdate}
              onQuestionTrigger={handleQuestionTrigger}
            />
          </div>

          <div className="bg-slate-900 rounded-xl p-4">
            <InteractiveCaptions
              captions={lesson.captions}
              difficultWords={lesson.difficultWords}
              currentTime={currentTime}
              canSeek={true}
              isTeacher={true}
              onWordClick={() => {
                setPauseTrigger(Date.now());
                updateServerState({ isPlaying: false });
              }}
              onShowVocabToClass={handleBroadcastVocab}
              lessonId={lesson.id}
              lessonTitle={lesson.title}
            />
          </div>

          {activeVideoVocab && (
            <VocabPopover
              vocab={activeVideoVocab}
              onClose={() => setActiveVideoVocab(null)}
              isTeacher={true}
              onShowToClass={() => handleBroadcastVocab(activeVideoVocab)}
            />
          )}
        </div>
      )}

      {/* VIEW MODE 2: Teacher Control Console (Questions, Student Responses, Difficult Words) */}
      {teacherViewMode === 'console' && (
        <div className="space-y-6">
          {/* Active Anonymous Response Spotlight Banner */}
          {session?.activeStudentResponse && (
            <div className="bg-indigo-50 border border-indigo-200 rounded-2xl p-4 shadow-xs flex items-center justify-between flex-wrap gap-3 text-xs animate-in fade-in">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-indigo-600 text-white flex items-center justify-center font-bold">
                  <Radio className="w-4 h-4 animate-pulse" />
                </div>
                <div>
                  <div className="font-bold text-indigo-950 flex items-center gap-2">
                    <span>Spotlighting Anonymous Response to Class</span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 font-mono">
                      100% Anonymous
                    </span>
                  </div>
                  <div className="text-indigo-800/80 font-mono truncate max-w-md">
                    "{session.activeStudentResponse.answerText}"
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => updateServerState({ activeStudentResponse: null })}
                className="px-3.5 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer shadow-2xs"
              >
                Unshow from Class
              </button>
            </div>
          )}

          {/* Main 2-Column Inspector: Questions List (Left 4 cols) vs Live Student Responses (Right 8 cols) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left Column: All Questions List (4 cols) */}
            <div className="lg:col-span-4 space-y-4">
              <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs space-y-3">
                <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-800">
                    <HelpCircle className="w-4 h-4 text-amber-600" />
                    <span>All Checkpoints & Questions ({lesson.questions.length})</span>
                  </div>
                </div>

                <div className="space-y-2 max-h-[550px] overflow-y-auto pr-1">
                  {orderedQuestions.map((q, idx) => {
                    const isSelected = inspectingQuestion?.id === q.id;
                    const isAutoPauseActive = session?.autoPauseAtCheckpoints !== false;
                    const currentActiveId = isAutoPauseActive
                      ? (session?.currentQuestionId !== undefined ? session.currentQuestionId : activeQuestion?.id)
                      : null;
                    const isActive = Boolean(currentActiveId && currentActiveId === q.id);
                    const answeredCount = studentsList.filter((s) => s.answers[q.id]).length;

                    return (
                      <div
                        key={q.id}
                        onClick={() => setSelectedQuestionId(q.id)}
                        className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer space-y-2 ${
                          isSelected
                            ? 'bg-amber-50/80 border-amber-300 ring-2 ring-amber-400/30 shadow-xs'
                            : 'bg-slate-50/60 border-slate-200 hover:bg-slate-100/60'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold text-slate-900 flex items-center gap-1.5">
                            <span className="w-5 h-5 rounded-md bg-slate-900 text-white flex items-center justify-center text-[10px] font-bold">
                              {idx + 1}
                            </span>
                            <span className="font-mono text-amber-800">
                              {formatSeconds(q.timestamp)}
                            </span>
                          </span>

                          <div className="flex items-center gap-1.5">
                            {session?.revealedKeyQuestionIds?.includes(q.id) && (
                              <span
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-200 font-bold text-[9px]"
                                title={
                                  q.type === 'open_ended'
                                    ? 'Feedback / suggested answer sent to students'
                                    : 'Answer key is visible to students'
                                }
                              >
                                {q.type === 'open_ended' ? (
                                  <Send className="w-2.5 h-2.5" />
                                ) : (
                                  <KeyRound className="w-2.5 h-2.5" />
                                )}
                                <span>{q.type === 'open_ended' ? 'Feedback Sent' : 'Key Shown'}</span>
                              </span>
                            )}
                            {isActive && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-500 text-slate-950 font-extrabold text-[9px] uppercase animate-pulse">
                                Active Now
                              </span>
                            )}
                            <span className="text-[10px] font-semibold text-slate-500 font-mono">
                              {answeredCount}/{totalStudents} Answered
                            </span>
                          </div>
                        </div>

                        <p className="text-xs text-slate-700 font-medium line-clamp-2 leading-relaxed">
                          {q.prompt}
                        </p>

                        {/* Options & Answer Key Snapshot */}
                        <div className="pt-1.5 flex items-center justify-between text-[10px] text-slate-500 border-t border-slate-100 flex-wrap gap-1">
                          <span className="uppercase font-semibold text-slate-400">
                            {q.type.replace('_', ' ')}
                            {q.options ? ` (${q.options.length} options)` : ''}
                          </span>
                          {q.type === 'open_ended' ? (
                            <span className="font-semibold text-indigo-800 bg-indigo-50 px-2 py-0.5 rounded border border-indigo-200 truncate max-w-[170px]">
                              {(q.explanationCorrect || q.explanationIncorrect || q.explanation)?.trim()
                                ? 'Has Suggested Answer'
                                : 'Open Reflection'}
                            </span>
                          ) : (
                            <span className="font-semibold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200 truncate max-w-[170px]">
                              Key: {q.type === 'multiple_choice'
                                ? `Option ${(q.correctAnswer || (q.correctAnswers ? q.correctAnswers.join(', ') : 'a')).toUpperCase()}`
                                : q.type === 'true_false'
                                ? String(q.correctAnswer || 'true').toUpperCase()
                                : q.correctAnswer || 'Answer key'}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Target Vocabulary / Difficult Words Panel */}
              <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs space-y-3">
                <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-800">
                    <BookOpen className="w-4 h-4 text-amber-600" />
                    <span>Difficult Words ({lesson.difficultWords.length})</span>
                  </div>
                </div>

                <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                  {lesson.difficultWords.map((v) => {
                    const isShown =
                      session?.activeVocabWord &&
                      session.activeVocabWord.word.toLowerCase() === v.word.toLowerCase();

                    return (
                      <div
                        key={v.word}
                        className={`p-3 rounded-xl border flex items-center justify-between gap-3 text-xs ${
                          isShown
                            ? 'bg-amber-100/70 border-amber-400'
                            : 'bg-slate-50 border-slate-200'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 flex items-center gap-1.5">
                            <span className="truncate">{v.word}</span>
                            <span className="text-[9px] px-1.5 py-0.2 rounded font-bold bg-amber-200 text-amber-900">
                              {v.cefrLevel}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 truncate mt-0.5">
                            {v.definition}
                          </div>
                        </div>

                        {/* Show to Class / Unshow Button */}
                        {isShown ? (
                          <button
                            type="button"
                            onClick={handleDismissVocabSpotlight}
                            className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-lg text-xs shrink-0 transition-colors cursor-pointer shadow-xs"
                            title="Remove vocabulary spotlight from student screens"
                          >
                            Unshow
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleBroadcastVocab(v)}
                            className="px-3 py-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-lg text-xs shrink-0 transition-colors cursor-pointer shadow-xs"
                            title="Spotlight this word to the whole class"
                          >
                            Show to Class
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Right Column: Detailed Student Responses Inspector (8 cols) */}
            <div className="lg:col-span-8 space-y-4">
              {inspectingQuestion && (
                <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs space-y-5">
                  {/* Question Header & Controls */}
                  <div className="space-y-3 pb-4 border-b border-slate-100">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <div className="flex items-center gap-2">
                        <span className="px-2.5 py-1 bg-slate-900 text-white rounded-lg text-xs font-bold">
                          {inspectingQuestion.type.replace('_', ' ').toUpperCase()}
                        </span>
                        <span className="px-2 py-0.5 bg-amber-100 text-amber-900 rounded-md text-xs font-mono font-bold">
                          {formatSeconds(inspectingQuestion.timestamp)}
                        </span>
                        <span className="text-xs text-slate-500">
                          {inspectingQuestion.type === 'open_ended'
                            ? 'Ungraded (No points)'
                            : `${getQuestionMaxPoints(inspectingQuestion)} points`}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 flex-wrap">
                        {typeof inspectingQuestion.timestamp === 'number' && (
                          (session?.currentQuestionId || activeQuestion?.id) === inspectingQuestion.id ? (
                            <span className="px-3 py-1.5 bg-amber-500 text-slate-950 font-bold rounded-xl text-xs flex items-center gap-1.5 shadow-2xs">
                              <span className="w-2 h-2 rounded-full bg-slate-950 animate-ping" />
                              Active Now on Student Screens
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleSeekToQuestion(inspectingQuestion)}
                              className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl text-xs transition-colors cursor-pointer shadow-xs flex items-center gap-1.5"
                            >
                              <Play className="w-3.5 h-3.5 fill-current" />
                              Jump Video Here
                            </button>
                          )
                        )}

                        {(() => {
                          const isOpenEnded = inspectingQuestion.type === 'open_ended';
                          const isRevealed = Boolean(
                            session?.revealedKeyQuestionIds?.includes(inspectingQuestion.id)
                          );
                          return (
                            <button
                              type="button"
                              onClick={() => handleToggleShowKey(inspectingQuestion.id)}
                              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer shadow-xs flex items-center gap-1.5 border ${
                                isRevealed
                                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-700'
                                  : 'bg-amber-500 hover:bg-amber-400 text-slate-950 border-amber-500'
                              }`}
                              title={
                                isOpenEnded
                                  ? isRevealed
                                    ? 'Feedback is currently visible to all students (click to hide)'
                                    : 'Send feedback / suggested answer for this open reflection to all students'
                                  : isRevealed
                                  ? 'Key is currently visible to students (click to hide)'
                                  : 'Show the answer key for this question to all students'
                              }
                            >
                              {isOpenEnded ? (
                                <Send className="w-3.5 h-3.5" />
                              ) : (
                                <KeyRound className="w-3.5 h-3.5" />
                              )}
                              <span>
                                {isOpenEnded
                                  ? isRevealed
                                    ? 'Feedback Sent (Hide)'
                                    : 'Send Feedback'
                                  : isRevealed
                                  ? 'Key Shown (Hide)'
                                  : 'Show Key'}
                              </span>
                            </button>
                          );
                        })()}
                      </div>
                    </div>

                    <h3 className="text-base font-bold text-slate-900 leading-snug">
                      {inspectingQuestion.prompt}
                    </h3>

                    {/* Question Image if present */}
                    {inspectingQuestion.imageUrl && (
                      <div className="rounded-xl overflow-hidden border border-slate-200 bg-slate-50 flex items-center justify-center p-1.5 shadow-2xs">
                        <img
                          src={inspectingQuestion.imageUrl}
                          alt="Question Illustration"
                          onError={(e) => {
                            (e.currentTarget as HTMLImageElement).style.display = 'none';
                          }}
                          className="max-h-52 max-w-full object-contain rounded-lg"
                        />
                      </div>
                    )}

                    {/* Question Tip if present */}
                    {(inspectingQuestion.tip?.trim() || (inspectingQuestion.tipTimestamps && inspectingQuestion.tipTimestamps.length > 0)) && (
                      <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-950 flex items-start gap-2 shadow-2xs">
                        <Lightbulb className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5 fill-amber-400" />
                        <div className="space-y-1.5 flex-1">
                          {inspectingQuestion.tip && inspectingQuestion.tip.trim().length > 0 && (
                            <div>
                              <span className="font-bold text-amber-900">Student Tip: </span>
                              <span>{inspectingQuestion.tip}</span>
                            </div>
                          )}
                          {inspectingQuestion.tipTimestamps && inspectingQuestion.tipTimestamps.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[11px] font-bold text-amber-900">Tip Timestamps:</span>
                              {inspectingQuestion.tipTimestamps.map((ts, tIdx) => {
                                const range = normalizeTipTimestamp(ts);
                                if (!range) return null;
                                return (
                                  <span
                                    key={`${inspectingQuestion.id}-t-tip-ts-${tIdx}-${range.start}-${range.end ?? ''}`}
                                    className="px-1.5 py-0.5 rounded bg-white border border-amber-300 font-mono text-[10px] font-bold text-amber-900"
                                  >
                                    {formatTipTimestampRange(range, formatSeconds)}
                                  </span>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Options & Correct Answer Key for Teacher Inspection */}
                    {inspectingQuestion.type === 'multiple_choice' && inspectingQuestion.options && (
                      <div className="space-y-1.5 pt-1">
                        <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                          <span>Question Options & Answer Key:</span>
                          {inspectingQuestion.allowMultipleAnswers && (
                            <span className="text-indigo-600 font-semibold lowercase">
                              (multi-select allowed)
                            </span>
                          )}
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {inspectingQuestion.options.map((opt) => {
                            const isCorrect =
                              inspectingQuestion.correctAnswers?.includes(opt.id) ||
                              inspectingQuestion.correctAnswer === opt.id ||
                              inspectingQuestion.correctAnswer === opt.text;

                            return (
                              <div
                                key={opt.id}
                                className={`p-2.5 rounded-xl border text-xs flex items-start gap-2.5 transition-colors ${
                                  isCorrect
                                    ? 'bg-emerald-50/90 border-emerald-300 text-emerald-950 font-semibold ring-1 ring-emerald-400/40 shadow-2xs'
                                    : 'bg-slate-50 border-slate-200 text-slate-700'
                                }`}
                              >
                                <span
                                  className={`w-5 h-5 rounded-md flex items-center justify-center font-mono font-bold text-[11px] shrink-0 uppercase ${
                                    isCorrect
                                      ? 'bg-emerald-600 text-white'
                                      : 'bg-slate-200 text-slate-700'
                                  }`}
                                >
                                  {opt.id}
                                </span>
                                <span className="flex-1 leading-snug">{opt.text}</span>
                                {isCorrect && (
                                  <span className="px-1.5 py-0.5 rounded text-[10px] bg-emerald-200 text-emerald-900 font-bold shrink-0 flex items-center gap-0.5">
                                    <Check className="w-3 h-3 stroke-[2.5]" />
                                    <span>Correct</span>
                                  </span>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* True / False Question Options */}
                    {inspectingQuestion.type === 'true_false' && (
                      <div className="space-y-1.5 pt-1">
                        <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                          Answer Key:
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          {['true', 'false'].map((tf) => {
                            const isCorrect =
                              (inspectingQuestion.correctAnswer || '').toLowerCase() === tf;

                            return (
                              <div
                                key={tf}
                                className={`p-2.5 rounded-xl border text-xs flex items-center justify-between capitalize ${
                                  isCorrect
                                    ? 'bg-emerald-50 border-emerald-300 text-emerald-950 font-bold ring-1 ring-emerald-400/40'
                                    : 'bg-slate-50 border-slate-200 text-slate-600'
                                }`}
                              >
                                <span>{tf}</span>
                                {isCorrect && (
                                  <span className="px-1.5 py-0.5 rounded text-[10px] bg-emerald-200 text-emerald-900 font-bold flex items-center gap-0.5">
                                    <Check className="w-3 h-3 stroke-[2.5]" />
                                    <span>Correct</span>
                                  </span>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Fill in the Blank Expected Answer */}
                    {inspectingQuestion.type === 'close_ended' && (
                      <div className="p-3 bg-emerald-50/80 border border-emerald-200 rounded-xl text-xs space-y-1">
                        <div className="font-bold text-emerald-900 flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Expected Correct Answer:</span>
                        </div>
                        <div className="font-mono text-sm font-bold text-emerald-950 bg-white/90 p-2 rounded-lg border border-emerald-200">
                          "{inspectingQuestion.correctAnswer}"
                        </div>
                      </div>
                    )}

                    {/* Matching Pairs Key */}
                    {inspectingQuestion.type === 'matching' && inspectingQuestion.matchingPairs && inspectingQuestion.matchingPairs.length > 0 && (
                      <div className="space-y-1.5 pt-1">
                        <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                          Correct Matching Key:
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                          {inspectingQuestion.matchingPairs.map((pair, pIdx) => (
                            <div
                              key={pIdx}
                              className="p-2 rounded-lg bg-emerald-50/80 border border-emerald-200 text-xs flex items-center justify-between gap-2"
                            >
                              <span className="font-semibold text-emerald-950">{pair.left}</span>
                              <span className="text-emerald-600 font-bold">➔</span>
                              <span className="font-medium text-emerald-900">{pair.right}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Drag and Drop Categories & Items Answer Key */}
                    {inspectingQuestion.type === 'drag_and_drop' && inspectingQuestion.categories && inspectingQuestion.categories.length > 0 && (
                      <div className="space-y-1.5 pt-1">
                        <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                          Correct Category Breakdown:
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {inspectingQuestion.categories.map((cat) => (
                            <div
                              key={cat.id}
                              className="p-2.5 rounded-lg bg-emerald-50/80 border border-emerald-200 text-xs space-y-1"
                            >
                              <div className="font-bold text-emerald-950 uppercase tracking-wide text-[11px]">
                                {cat.name}
                              </div>
                              <div className="flex flex-wrap gap-1">
                                {cat.items.map((it, iIdx) => (
                                  <span
                                    key={iIdx}
                                    className="px-1.5 py-0.5 rounded bg-white text-emerald-900 border border-emerald-300 text-[10px] font-semibold"
                                  >
                                    {it}
                                  </span>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Explanations / Suggested Answer for teacher reference */}
                    {(inspectingQuestion.explanationCorrect ||
                      inspectingQuestion.explanationIncorrect ||
                      inspectingQuestion.explanation) && (
                      inspectingQuestion.type === 'open_ended' ? (
                        <div className="p-3 bg-indigo-50/70 border border-indigo-200 rounded-xl text-xs space-y-1">
                          <div className="font-bold text-indigo-900 uppercase text-[10px] flex items-center gap-1.5">
                            <BookOpen className="w-3.5 h-3.5 text-indigo-600" />
                            <span>Suggested Answer:</span>
                          </div>
                          <p className="text-indigo-950 leading-relaxed font-normal whitespace-pre-line">
                            {inspectingQuestion.explanationCorrect ||
                              inspectingQuestion.explanationIncorrect ||
                              inspectingQuestion.explanation}
                          </p>
                        </div>
                      ) : (
                        <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs space-y-1.5">
                          <div className="font-bold text-slate-600 uppercase text-[10px] flex items-center gap-1.5">
                            <BookOpen className="w-3.5 h-3.5 text-slate-500" />
                            <span>Teacher Explanations & Learning Notes:</span>
                          </div>
                          {inspectingQuestion.explanationCorrect && (
                            <div className="text-emerald-900 bg-emerald-50/70 border border-emerald-200 rounded-lg p-2 leading-relaxed">
                              <span className="font-bold">If Right: </span>
                              {inspectingQuestion.explanationCorrect}
                            </div>
                          )}
                          {inspectingQuestion.explanationIncorrect && (
                            <div className="text-rose-900 bg-rose-50/70 border border-rose-200 rounded-lg p-2 leading-relaxed">
                              <span className="font-bold">If Wrong: </span>
                              {inspectingQuestion.explanationIncorrect}
                            </div>
                          )}
                          {!inspectingQuestion.explanationCorrect &&
                            !inspectingQuestion.explanationIncorrect &&
                            inspectingQuestion.explanation && (
                              <p className="text-slate-800 leading-relaxed font-normal">
                                {inspectingQuestion.explanation}
                              </p>
                            )}
                        </div>
                      )
                    )}
                  </div>

                  {/* Student Live Responses Roster */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-2">
                        <Users className="w-4 h-4 text-amber-600" />
                        <span>Live Student Responses ({studentsList.filter((s) => s.answers[inspectingQuestion.id]).length}/{totalStudents} submitted)</span>
                      </h4>
                    </div>

                    {studentsList.length === 0 ? (
                      <div className="text-center py-10 bg-slate-50 border border-dashed border-slate-200 rounded-xl text-xs text-slate-500 space-y-2">
                        <p>No students have joined this room yet.</p>
                        <p className="text-amber-700 font-medium">Click "+ 4 Test Students" in the top bar to simulate live responses!</p>
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                        {studentsList.map((stu) => {
                          const record = stu.answers[inspectingQuestion.id];
                          const hasAnswered = !!record;

                          // Format the student's answer text
                          let formattedResponse = 'Not answered yet';
                          if (hasAnswered) {
                            const val = record.answer;
                            if (inspectingQuestion.options) {
                              const opt = inspectingQuestion.options.find((o) => o.id === val);
                              formattedResponse = opt ? `Option ${opt.id.toUpperCase()}: "${opt.text}"` : String(val);
                            } else if (inspectingQuestion.type === 'drag_and_drop' && typeof val === 'object' && val !== null) {
                              const entries = Object.entries(val as Record<string, string[]>);
                              formattedResponse = entries
                                .map(([catId, items]) => {
                                  const cat = inspectingQuestion.categories?.find((c) => c.id === catId);
                                  const catName = cat?.name || catId;
                                  return `${catName}: [${items.join(', ')}]`;
                                })
                                .join(' | ');
                            } else if (Array.isArray(val)) {
                              formattedResponse = val.join(', ');
                            } else if (typeof val === 'object' && val !== null) {
                              formattedResponse = JSON.stringify(val);
                            } else {
                              formattedResponse = String(val);
                            }
                          }

                          return (
                            <div
                              key={stu.id}
                              className={`p-3.5 flex items-center justify-between gap-4 text-xs ${
                                hasAnswered ? 'bg-white' : 'bg-slate-50/50'
                              }`}
                            >
                              <div className="flex items-center gap-3 min-w-[140px]">
                                <span className={`w-2 h-2 rounded-full ${hasAnswered ? 'bg-emerald-500' : 'bg-amber-400 animate-pulse'}`}></span>
                                <div>
                                  <div className="font-bold text-slate-800 flex items-center gap-1.5">
                                    <span>{stu.name}</span>
                                    {stu.isBot && (
                                      <span className="text-[9px] px-1 bg-indigo-50 text-indigo-700 border border-indigo-200 rounded font-mono">
                                        Bot
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[10px] text-slate-400 font-mono">
                                    Total: {stu.score} pts
                                  </div>
                                </div>
                              </div>

                              {/* Student's Exact Submitted Answer */}
                              <div className="flex-1 px-3">
                                {hasAnswered ? (
                                  <div className="p-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-800 font-mono text-[11px] leading-relaxed">
                                    "{formattedResponse}"
                                  </div>
                                ) : (
                                  <span className="text-slate-400 italic">Waiting for student response...</span>
                                )}
                              </div>

                              {/* Score & Show to Class Button */}
                              <div className="flex items-center justify-end gap-2 shrink-0">
                                {hasAnswered && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const isSpotlighted =
                                        session?.activeStudentResponse?.questionId === inspectingQuestion.id &&
                                        session?.activeStudentResponse?.answerText === formattedResponse;

                                      if (isSpotlighted) {
                                        updateServerState({ activeStudentResponse: null });
                                      } else {
                                        let resolvedExplanation: string | undefined;
                                        if (inspectingQuestion.type === 'open_ended') {
                                          const isFeedbackSent = Boolean(
                                            session?.revealedKeyQuestionIds?.includes(inspectingQuestion.id)
                                          );
                                          if (isFeedbackSent) {
                                            resolvedExplanation =
                                              inspectingQuestion.explanationCorrect ||
                                              inspectingQuestion.explanationIncorrect ||
                                              inspectingQuestion.explanation ||
                                              undefined;
                                          }
                                        } else {
                                          const hasSpecificExp =
                                            inspectingQuestion.explanationCorrect !== undefined ||
                                            inspectingQuestion.explanationIncorrect !== undefined;
                                          resolvedExplanation = record.isCorrect
                                            ? (inspectingQuestion.explanationCorrect ||
                                                (!hasSpecificExp ? inspectingQuestion.explanation : ''))
                                            : (inspectingQuestion.explanationIncorrect ||
                                                (!hasSpecificExp ? inspectingQuestion.explanation : ''));
                                        }
                                        updateServerState({
                                          activeStudentResponse: {
                                            questionId: inspectingQuestion.id,
                                            questionPrompt: inspectingQuestion.prompt,
                                            questionType: inspectingQuestion.type,
                                            answerText: formattedResponse,
                                            isCorrect:
                                              inspectingQuestion.type === 'open_ended'
                                                ? undefined
                                                : record.isCorrect,
                                            explanation: resolvedExplanation || undefined,
                                          },
                                        });
                                      }
                                    }}
                                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 transition-all cursor-pointer shadow-2xs ${
                                      session?.activeStudentResponse?.questionId === inspectingQuestion.id &&
                                      session?.activeStudentResponse?.answerText === formattedResponse
                                        ? 'bg-rose-600 hover:bg-rose-700 text-white'
                                        : 'bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300'
                                    }`}
                                    title={
                                      session?.activeStudentResponse?.questionId === inspectingQuestion.id &&
                                      session?.activeStudentResponse?.answerText === formattedResponse
                                        ? 'Unshow this response from the class'
                                        : 'Show this student answer to the whole class anonymously'
                                    }
                                  >
                                    <Radio className="w-3 h-3" />
                                    <span>
                                      {session?.activeStudentResponse?.questionId === inspectingQuestion.id &&
                                      session?.activeStudentResponse?.answerText === formattedResponse
                                        ? 'Unshow'
                                        : 'Show to Class'}
                                    </span>
                                  </button>
                                )}

                                <div className="text-right min-w-[75px]">
                                  {hasAnswered ? (
                                    inspectingQuestion.type === 'open_ended' ? (
                                      <span className="inline-flex items-center px-2.5 py-1 bg-indigo-50 text-indigo-800 rounded-lg font-bold text-[11px]">
                                        <span>Submitted</span>
                                      </span>
                                    ) : record.isCorrect ? (
                                      <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-100 text-emerald-800 rounded-lg font-bold text-[11px]">
                                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                        <span>+{record.points} pts</span>
                                      </span>
                                    ) : (record.points || 0) > 0 ? (
                                      <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-amber-100 text-amber-900 rounded-lg font-bold text-[11px]">
                                        <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                                        <span>+{record.points} pts</span>
                                      </span>
                                    ) : (
                                      <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-rose-100 text-rose-800 rounded-lg font-bold text-[11px]">
                                        <XCircle className="w-3.5 h-3.5 text-rose-600" />
                                        <span>0 pts</span>
                                      </span>
                                    )
                                  ) : (
                                    <span className="text-slate-400 text-[11px]">Pending</span>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
