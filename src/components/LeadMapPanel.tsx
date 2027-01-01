import React, { useState, useCallback, useEffect, useMemo } from "react";
import {
  Map as GoogleMap,
  AdvancedMarker,
  Pin,
  InfoWindow,
  useMap,
  useAdvancedMarkerRef,
  useApiIsLoaded,
  useApiLoadingStatus,
  APILoadingStatus,
} from "@vis.gl/react-google-maps";
import { Lead } from "../types";
import { Star, Phone, Globe, MapPin, Navigation, Search, BookmarkPlus, Check } from "lucide-react";

const Z_INDEX_SELECTED = 1000;
const Z_INDEX_HOVER = 999;

interface AdvancedMarkerWithRefProps {
  lead: Lead;
  isSelected: boolean;
  isHovered: boolean;
  isSaved: boolean;
  zIndex: number;
  onMarkerClick: (lead: Lead, marker: google.maps.marker.AdvancedMarkerElement) => void;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
}

const AdvancedMarkerWithRef: React.FC<AdvancedMarkerWithRefProps> = ({
  lead,
  isSelected,
  isHovered,
  isSaved,
  zIndex,
  onMarkerClick,
  onMouseEnter,
  onMouseLeave,
}) => {
  const [markerRef, marker] = useAdvancedMarkerRef();

  if (!lead.location) return null;

  const pinBg = isSelected
    ? "#4F46E5"
    : isSaved
      ? "#16A34A"
      : isHovered
        ? "#1E293B"
        : "#0F172A";

  const pinBorder = isSelected ? "#312E81" : isSaved ? "#14532D" : "#334155";

  return (
    <AdvancedMarker
      ref={markerRef}
      position={lead.location}
      zIndex={zIndex}
      title={lead.companyName}
      onClick={() => {
        if (marker) {
          onMarkerClick(lead, marker);
        }
      }}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    >
      <Pin
        background={pinBg}
        borderColor={pinBorder}
        glyphColor="#FFFFFF"
        scale={isSelected ? 1.2 : isHovered ? 1.1 : 1.0}
      />
    </AdvancedMarker>
  );
};

interface MapCameraControllerProps {
  leads: Lead[];
  selectedLead: Lead | null;
  defaultCenter: { lat: number; lng: number };
}

const MapCameraController: React.FC<MapCameraControllerProps> = ({
  leads,
  selectedLead,
  defaultCenter,
}) => {
  const map = useMap();

  // Fit bounds when a new set of leads loads
  useEffect(() => {
    if (!map) return;
    const located = leads.filter((l) => l.location);
    if (located.length === 0) {
      map.panTo(defaultCenter);
      map.setZoom(11);
      return;
    }

    if (located.length === 1 && located[0].location) {
      map.panTo(located[0].location);
      map.setZoom(13);
      return;
    }

    if (typeof google !== "undefined" && google.maps?.LatLngBounds) {
      const bounds = new google.maps.LatLngBounds();
      located.forEach((l) => {
        if (l.location) bounds.extend(l.location);
      });
      map.fitBounds(bounds, 48);
    }
  }, [map, leads, defaultCenter]);

  // Smoothly pan to selected lead when clicked in the list
  useEffect(() => {
    if (!map || !selectedLead?.location) return;
    map.panTo(selectedLead.location);
    const currentZoom = map.getZoom() || 11;
    if (currentZoom < 13) {
      map.setZoom(13);
    }
  }, [map, selectedLead]);

  return null;
};

interface LeadMapPanelProps {
  leads: Lead[];
  selectedLeadId: string | null;
  hoveredLeadId: string | null;
  savedLeadIds: Set<string>;
  defaultCenter: { lat: number; lng: number };
  onSelectLead: (lead: Lead) => void;
  onHoverLead: (id: string | null) => void;
  onSaveLead: (lead: Lead) => void;
  onSearchMapArea?: (center: { lat: number; lng: number }) => void;
  isSearching?: boolean;
}

export default function LeadMapPanel({
  leads,
  selectedLeadId,
  hoveredLeadId,
  savedLeadIds,
  defaultCenter,
  onSelectLead,
  onHoverLead,
  onSaveLead,
  onSearchMapArea,
  isSearching = false,
}: LeadMapPanelProps) {
  const isLoaded = useApiIsLoaded();
  const loadingStatus = useApiLoadingStatus();
  const map = useMap();

  const [selectedMarker, setSelectedMarker] =
    useState<google.maps.marker.AdvancedMarkerElement | null>(null);
  const [infoOpen, setInfoOpen] = useState(false);
  const [mapMoved, setMapMoved] = useState(false);

  const selectedLead = useMemo(
    () => leads.find((l) => l.id === selectedLeadId) || null,
    [leads, selectedLeadId]
  );

  // Sort leads by descending latitude so southern markers render cleanly in front
  const sortedLocatedLeads = useMemo(() => {
    return leads
      .filter((l) => Boolean(l.location))
      .sort((a, b) => (b.location?.lat || 0) - (a.location?.lat || 0));
  }, [leads]);

  const handleMarkerClick = useCallback(
    (lead: Lead, marker: google.maps.marker.AdvancedMarkerElement) => {
      onSelectLead(lead);
      setSelectedMarker(marker);
      setInfoOpen(true);
    },
    [onSelectLead]
  );

  const handleCloseInfo = useCallback(() => {
    setInfoOpen(false);
  }, []);

  const handleSearchAreaClick = () => {
    if (!map || !onSearchMapArea) return;
    const center = map.getCenter();
    if (center) {
      setMapMoved(false);
      onSearchMapArea({ lat: center.lat(), lng: center.lng() });
    }
  };

  if (loadingStatus === APILoadingStatus.FAILED || loadingStatus === APILoadingStatus.AUTH_FAILURE) {
    return (
      <div className="h-[420px] lg:h-[640px] w-full bg-slate-100 border border-slate-200 rounded-xl flex flex-col items-center justify-center p-6 text-center space-y-2">
        <MapPin className="w-8 h-8 text-slate-400" />
        <p className="text-sm font-semibold text-slate-800">Interactive Map Unavailable</p>
        <p className="text-xs text-slate-500 max-w-xs">
          Unable to load Google Maps tiles right now. You can still use the direct Google Maps profile links on each business card.
        </p>
      </div>
    );
  }

  return (
    <div className="relative h-[460px] lg:h-[calc(100vh-14rem)] min-h-[420px] w-full rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
      {!isLoaded && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-slate-100 text-xs font-medium text-slate-500">
          Loading live Google Map...
        </div>
      )}

      {/* Search This Area Floating Button */}
      {onSearchMapArea && mapMoved && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20">
          <button
            type="button"
            disabled={isSearching}
            onClick={handleSearchAreaClick}
            className="bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold px-4 py-2 rounded-lg shadow-md flex items-center gap-2 transition cursor-pointer whitespace-nowrap disabled:opacity-60"
          >
            <Search className="w-3.5 h-3.5 text-indigo-400" />
            {isSearching ? "Scanning area..." : "Search This Map Area"}
          </button>
        </div>
      )}

      <GoogleMap
        mapId="DEMO_MAP_ID"
        defaultCenter={defaultCenter}
        defaultZoom={11}
        gestureHandling="greedy"
        mapTypeControl={false}
        streetViewControl={false}
        fullscreenControl={true}
        internalUsageAttributionIds={["gmp_mcp_codeassist_v1_aistudio"]}
        onDragend={() => setMapMoved(true)}
        onZoomChanged={() => setMapMoved(true)}
        style={{ width: "100%", height: "100%" }}
      >
        <MapCameraController
          leads={sortedLocatedLeads}
          selectedLead={selectedLead}
          defaultCenter={defaultCenter}
        />

        {sortedLocatedLeads.map((lead, idx) => {
          let zIndex = idx;
          if (hoveredLeadId === lead.id) zIndex = Z_INDEX_HOVER;
          if (selectedLeadId === lead.id) zIndex = Z_INDEX_SELECTED;

          return (
            <AdvancedMarkerWithRef
              key={lead.id}
              lead={lead}
              isSelected={selectedLeadId === lead.id}
              isHovered={hoveredLeadId === lead.id}
              isSaved={savedLeadIds.has(lead.id)}
              zIndex={zIndex}
              onMarkerClick={handleMarkerClick}
              onMouseEnter={() => onHoverLead(lead.id)}
              onMouseLeave={() => onHoverLead(null)}
            />
          );
        })}

        {infoOpen && selectedMarker && selectedLead && (
          <InfoWindow
            anchor={selectedMarker}
            pixelOffset={[0, -4]}
            onCloseClick={handleCloseInfo}
          >
            <div className="p-1 max-w-[260px] space-y-2 text-slate-900">
              <div>
                <h4 className="font-semibold text-sm text-slate-900 leading-snug">
                  {selectedLead.companyName}
                </h4>
                <div className="flex items-center gap-1.5 text-xs text-slate-500 mt-0.5 tabular-nums">
                  <span>{selectedLead.specialty}</span>
                  {typeof selectedLead.rating === "number" && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-0.5 text-amber-600 font-medium">
                        <Star className="w-3 h-3 fill-amber-500 text-amber-500" />
                        {selectedLead.rating.toFixed(1)} ({selectedLead.userRatingCount || 0})
                      </span>
                    </>
                  )}
                </div>
              </div>

              {selectedLead.address && (
                <p className="text-xs text-slate-600 leading-snug">{selectedLead.address}</p>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                {selectedLead.phone && (
                  <a
                    href={`tel:${selectedLead.phone}`}
                    className="inline-flex items-center gap-1 text-slate-700 hover:text-indigo-600 font-mono"
                  >
                    <Phone className="w-3 h-3" />
                    {selectedLead.phone}
                  </a>
                )}
              </div>

              <div className="flex items-center gap-2 pt-1 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => onSaveLead(selectedLead)}
                  className={`flex-1 py-1.5 px-2.5 rounded text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer transition ${
                    savedLeadIds.has(selectedLead.id)
                      ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                      : "bg-indigo-600 text-white hover:bg-indigo-700"
                  }`}
                >
                  {savedLeadIds.has(selectedLead.id) ? (
                    <>
                      <Check className="w-3 h-3" /> Saved
                    </>
                  ) : (
                    <>
                      <BookmarkPlus className="w-3 h-3" /> Save Lead
                    </>
                  )}
                </button>

                {selectedLead.website && (
                  <a
                    href={selectedLead.website}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="py-1.5 px-2.5 rounded border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1"
                  >
                    <Globe className="w-3 h-3" />
                    Site
                  </a>
                )}

                {selectedLead.googleMapsUrl && (
                  <a
                    href={selectedLead.googleMapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="py-1.5 px-2.5 rounded border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1"
                  >
                    <Navigation className="w-3 h-3" />
                    Maps
                  </a>
                )}
              </div>
            </div>
          </InfoWindow>
        )}
      </GoogleMap>
    </div>
  );
}
