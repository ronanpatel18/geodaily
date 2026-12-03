import WorldMap from '../common/WorldMap';

/** Large decorative spinning globe that sits behind the home cards. */
export default function BackgroundGlobe() {
  return (
    <div className="lobby-globe" aria-hidden="true">
      <div className="globe-stage">
        <div className="globe-orbit" />
        <div className="globe-satellite" />
        <div className="map-preview">
          <WorldMap interactive={false} controls={false} labels={false} attribution={false} spin={15} className="worldmap--preview" />
        </div>
      </div>
    </div>
  );
}
