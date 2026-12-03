import AppHeader from '../common/AppHeader';
import DailyCard from './DailyCard';
import PracticeCard from './PracticeCard';
import QuickStats from './QuickStats';
import BackgroundGlobe from './BackgroundGlobe';
import { useApp } from '../../context/AppContext';
import { computeSummary, findDaily } from '../../lib/stats';
import { dailyNumber, dateKey, longDate } from '../../lib/format';
import { loadProgress } from '../../lib/progress';

export default function HomeScreen({ onNavigate, onStartDaily, onStartPractice }) {
  const { stats, settings } = useApp();
  const todayKey = dateKey();
  const summary = computeSummary(stats.games, todayKey);
  const completed = !!findDaily(stats.games, todayKey)?.rounds;
  const progress = completed ? null : loadProgress(todayKey);
  return (
    <div className="screen screen--home">
      <AppHeader variant="home" onNavigate={onNavigate} onPractice={onStartPractice} />
      <main className="container lobby">
        <section className="lobby-intro" aria-labelledby="lobby-heading">
          <span className="lobby-date">{longDate(todayKey)}</span>
          <h1 id="lobby-heading">Where are we today?</h1>
          <p className="lobby-description">Five locations. One daily challenge.</p>
        </section>
        <div className="lobby-stage">
          <BackgroundGlobe />
          <div className="home-grid">
            <DailyCard todayKey={todayKey} dailyNo={dailyNumber(todayKey)} completed={completed} resumeRound={progress ? progress.game.roundIndex + 1 : null} relaxed={settings.relaxed} onStart={onStartDaily} onViewSummary={() => onNavigate('summary')} />
            <PracticeCard onPlay={onStartPractice} />
          </div>
          <QuickStats summary={summary} units={settings.units} onViewStats={() => onNavigate('stats')} />
        </div>
        <p className="globe-attrib">Map © <a href="https://openfreemap.org" target="_blank" rel="noreferrer">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/" target="_blank" rel="noreferrer">OpenMapTiles</a> © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a></p>

      </main>
    </div>
  );
}
