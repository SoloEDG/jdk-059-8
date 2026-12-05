import { Aperture, Clapperboard, Landmark, Ruler } from 'lucide-react';
import { FacadePanel } from '../features/facade';
import { MappingPanel } from '../features/mapping';
import { MediaPanel } from '../features/media';
import { TimelinePanel } from '../features/timeline';
import { Stage, VenuePanel } from '../features/venue';
import { ClothLab } from '../features/cloth';
import '../features/cloth/cloth.css';
import { useShow } from './useShow';
import { useState } from 'react';

type Mode = 'cloth' | 'facade';

function FacadeConsole({ show }: { show: ReturnType<typeof useShow> }) {
  const { clock } = show;
  return <>
    <div className="console">
      <div className="left-stack">
        <FacadePanel selected={show.surface.id} select={show.selectSurface} />
        <MediaPanel items={show.artworks} selected={show.artworkId} select={show.setArtwork} importFile={show.importArtwork} />
      </div>
      <div className="center-stack">
        <Stage surfaces={show.surfaces} view={show.view} layers={show.layers} ambient={show.ambient}
          selected={show.surface.id} mapped={show.region} onSelect={show.selectSurface} playing={clock.playing} />
        <TimelinePanel time={clock.time} playing={clock.playing} seek={clock.seek} toggle={clock.toggle}
          selected={show.cueId} cues={show.cues} regions={show.regions} artworks={show.artworks}
          choose={show.selectCue} add={show.createCue} edit={show.editCue} remove={show.removeCue} canAdd={!!show.region} />
      </div>
      <div className="right-stack">
        <MappingPanel surface={show.surface} regions={show.related} current={show.region}
          choose={show.setRegion} add={show.createRegion} edit={show.editRegion} />
        <VenuePanel view={show.view} shownLight={show.ambient} setView={show.setView} />
      </div>
    </div>
    <p className="status" role="status">{show.message}</p>
  </>;
}

export function Workspace() {
  const [mode, setMode] = useState<Mode>('cloth');
  const show = useShow();
  return <main className="workspace">
    <header className="masthead">
      <div className="masthead-mark"><Aperture aria-hidden="true" size={23} /></div>
      <div className="title-block">
        <p>F A Ç A D E &nbsp; S T U D I O</p>
        <h1>幕面 <span>建筑投影映射演出台</span></h1>
      </div>
      <div className="mode-tabs" role="tablist" aria-label="工作台模式">
        <button type="button" role="tab" aria-selected={mode === 'cloth'}
          className={'mode-tab' + (mode === 'cloth' ? ' active' : '')}
          onClick={() => setMode('cloth')}>
          <Ruler size={14} aria-hidden="true" />布幕线宽校验
        </button>
        <button type="button" role="tab" aria-selected={mode === 'facade'}
          className={'mode-tab' + (mode === 'facade' ? ' active' : '')}
          onClick={() => setMode('facade')}>
          <Landmark size={14} aria-hidden="true" />建筑立面演出
        </button>
      </div>
      <div className="masthead-meta"><Clapperboard size={18} aria-hidden="true" />
        {mode === 'cloth' ? '张紧布幕 · 线宽 / 应变 / 遮挡' : '南立面 · 夜间演出'}
      </div>
    </header>
    {mode === 'cloth' ? <ClothLab /> : <FacadeConsole show={show} />}
  </main>;
}
