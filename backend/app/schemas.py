"""Pydantic v2 request/response contracts for Wardrove MVP."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

GarmentStateType = Literal[
    "ready",
    "washing",
    "drying",
    "repair",
    "packed",
    "lent",
    "misplaced",
    "reserved",
]

AttributeSource = Literal["auto_estimated", "user_confirmed", "system"]

FeedbackType = Literal[
    "like",
    "dislike",
    "worn",
    "too_warm",
    "too_cold",
    "uncomfortable",
    "skip",
]


class PaletteSwatch(BaseModel):
    hex: str
    name: str
    share: float
    lab: list[float]
    lch: dict[str, float | None]
    approx_tone: str
    temperature: str
    is_neutral: bool


class AttributeProvenance(BaseModel):
    field_name: str
    value: Any
    source: AttributeSource
    confidence: float
    model_revision: str = ""
    created_at: str


class GarmentStateEventOut(BaseModel):
    id: int
    garment_id: str
    state: GarmentStateType
    effective_from: str
    effective_until: str | None = None
    note: str = ""
    created_at: str


class GarmentStateEventCreate(BaseModel):
    state: GarmentStateType
    effective_from: str | None = None
    effective_until: str | None = None
    note: str = Field(default="", max_length=300)


class GarmentBase(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    category: str = Field(min_length=1, max_length=50)
    subcategory: str = Field(default="", max_length=60)
    color_main: str = Field(default="", max_length=60)
    color_main_hex: str = Field(default="", max_length=16)
    color_secondary: list[str] = Field(default_factory=list)
    pattern: str = Field(default="unknown", max_length=40)
    fabric: str = Field(default="", max_length=60)
    texture: str = Field(default="", max_length=60)
    fit: str = Field(default="unknown", max_length=40)
    silhouette: str = Field(default="", max_length=40)
    length: str = Field(default="", max_length=40)
    style: str = Field(default="", max_length=60)
    formality: int = Field(default=2, ge=1, le=5)
    seasons: list[str] = Field(default_factory=list)
    temp_min_c: float | None = Field(default=None, ge=-20, le=55)
    temp_max_c: float | None = Field(default=None, ge=-20, le=55)
    occasions: list[str] = Field(default_factory=list)
    is_closed_footwear: bool | None = None
    rain_friendly: bool | None = None
    hem_clearance: str = Field(default="unknown", max_length=40)
    sleeve_type: str = Field(default="", max_length=40)
    wear_modes: list[str] = Field(default_factory=list)
    notes: str = Field(default="", max_length=1000)
    purchase_price: float | None = Field(default=None, ge=0)
    is_sample: bool = False

    @field_validator("category")
    @classmethod
    def normalize_category(cls, v: str) -> str:
        return v.strip().lower().replace(" ", "_").replace("-", "_")


class GarmentCreate(GarmentBase):
    """Manual garment creation payload."""


class GarmentUpdate(BaseModel):
    """Partial update payload; every field supplied becomes `user_confirmed`."""

    model_config = ConfigDict(extra="ignore")

    name: str | None = Field(default=None, min_length=1, max_length=120)
    category: str | None = Field(default=None, min_length=1, max_length=50)
    subcategory: str | None = Field(default=None, max_length=60)
    color_main: str | None = Field(default=None, max_length=60)
    color_main_hex: str | None = Field(default=None, max_length=16)
    color_secondary: list[str] | None = None
    pattern: str | None = Field(default=None, max_length=40)
    fabric: str | None = Field(default=None, max_length=60)
    texture: str | None = Field(default=None, max_length=60)
    fit: str | None = Field(default=None, max_length=40)
    silhouette: str | None = Field(default=None, max_length=40)
    length: str | None = Field(default=None, max_length=40)
    style: str | None = Field(default=None, max_length=60)
    formality: int | None = Field(default=None, ge=1, le=5)
    seasons: list[str] | None = None
    temp_min_c: float | None = Field(default=None, ge=-20, le=55)
    temp_max_c: float | None = Field(default=None, ge=-20, le=55)
    occasions: list[str] | None = None
    is_closed_footwear: bool | None = None
    rain_friendly: bool | None = None
    hem_clearance: str | None = Field(default=None, max_length=40)
    sleeve_type: str | None = Field(default=None, max_length=40)
    wear_modes: list[str] | None = None
    notes: str | None = Field(default=None, max_length=1000)
    purchase_price: float | None = Field(default=None, ge=0)
    active_status: Literal["active", "archived"] | None = None


class GarmentOut(BaseModel):
    id: str
    name: str
    category: str
    subcategory: str
    role: str
    color_main: str
    color_main_hex: str
    color_secondary: list[str]
    pattern: str
    fabric: str
    texture: str
    fit: str
    silhouette: str
    length: str
    style: str
    formality: int
    seasons: list[str]
    temp_min_c: float | None
    temp_max_c: float | None
    occasions: list[str]
    is_closed_footwear: bool | None
    rain_friendly: bool | None
    hem_clearance: str
    sleeve_type: str
    wear_modes: list[str]
    image_original_url: str | None = None
    image_processed_url: str | None = None
    image_thumb_url: str | None = None
    processing_method: str
    processing_status: str
    processing_note: str
    dominant_palette: list[PaletteSwatch]
    notes: str
    purchase_price: float | None
    is_sample: bool = False
    active_status: str
    current_state: GarmentStateType
    wear_count: int = 0
    last_worn_at: str | None = None
    cost_per_wear: float | None = None
    provenance: dict[str, AttributeProvenance] = Field(default_factory=dict)
    revision: int
    created_at: str
    updated_at: str


class DislikedCombo(BaseModel):
    a: str
    b: str
    reason: str = ""


class UserProfileIn(BaseModel):
    display_name: str = Field(default="", max_length=80)
    height_cm: float | None = Field(default=None, ge=80, le=250)
    optional_measurements: dict[str, float] = Field(default_factory=dict)
    fit_preferences: list[str] = Field(default_factory=list)
    preferred_colours: list[str] = Field(default_factory=list)
    disliked_colours: list[str] = Field(default_factory=list)
    preferred_silhouettes: list[str] = Field(default_factory=list)
    preferred_styles: list[str] = Field(default_factory=list)
    preferred_formality: int | None = Field(default=None, ge=1, le=5)
    comfort_requirements: list[str] = Field(default_factory=list)
    disliked_combinations: list[DislikedCombo] = Field(default_factory=list)
    lifestyle_notes: str = Field(default="", max_length=1000)
    theme: Literal["light", "dark", "night", "system"] = "light"


class UserProfileOut(UserProfileIn):
    updated_at: str


class ScoringWeightsIn(BaseModel):
    occasion: float = Field(ge=0, le=100)
    exposure: float = Field(ge=0, le=100)
    comfort: float = Field(ge=0, le=100)
    composition: float = Field(ge=0, le=100)
    taste: float = Field(ge=0, le=100)
    rotation: float = Field(ge=0, le=100)
    diversity_lambda: float = Field(default=5.0, ge=0, le=30)

    def as_dict(self) -> dict[str, float]:
        return {
            "occasion": self.occasion,
            "exposure": self.exposure,
            "comfort": self.comfort,
            "composition": self.composition,
            "taste": self.taste,
            "rotation": self.rotation,
        }


class OutfitContext(BaseModel):
    occasion: str = "casual"
    time_of_day: str = "morning"
    season: str = "all_season"
    weather: str = "clear"
    temperature_c: float = Field(default=26.0, ge=-20, le=55)
    indoor_ac: bool = False
    activity: str = "moderate"
    formality_target: int | None = Field(default=None, ge=1, le=5)
    require_closed_footwear: bool = False
    strict_formality: bool = True
    vibe: str = "balanced"
    preferred_style: str = ""
    comfort_priority: str = "normal"
    template_preference: str = "auto"
    locked_garment_ids: list[str] = Field(default_factory=list)
    excluded_garment_ids: list[str] = Field(default_factory=list)
    max_results: int = Field(default=3, ge=1, le=5)
    weight_preset: str = "custom"
    target_date: str | None = None
    include_optional_layer: bool = True


class SavedOutfitCreate(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=500)
    template: str = "separates"
    garment_ids: list[str] = Field(min_length=1)
    members: list[dict[str, Any]] | None = None
    context: dict[str, Any] = Field(default_factory=dict)
    score_total: float | None = None
    evidence_coverage: float | None = None
    explanation: dict[str, Any] = Field(default_factory=dict)
    is_favourite: bool = False
    status: Literal["saved", "planned", "worn", "skipped"] = "saved"


class SavedOutfitUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=500)
    is_favourite: bool | None = None
    status: Literal["saved", "planned", "worn", "skipped"] | None = None


class FeedbackCreate(BaseModel):
    outfit_id: str | None = None
    garment_ids: list[str] = Field(default_factory=list)
    occasion: str = ""
    feedback_type: FeedbackType
    reason: str = Field(default="", max_length=300)
    context_snapshot: dict[str, Any] = Field(default_factory=dict)


class WishlistItemCreate(BaseModel):
    role_category: str = Field(min_length=1, max_length=60)
    description: str = Field(min_length=1, max_length=240)
    suggested_colours: list[str] = Field(default_factory=list)
    occasion: str = Field(default="", max_length=60)
    reason: str = Field(default="", max_length=400)
    priority: Literal["low", "optional", "high"] = "optional"


class WishlistItemUpdate(BaseModel):
    is_acquired: bool | None = None
    priority: Literal["low", "optional", "high"] | None = None
    description: str | None = Field(default=None, min_length=1, max_length=240)


class PlannerEntryUpsert(BaseModel):
    outfit_id: str | None = None
    note: str = Field(default="", max_length=300)


class EraseSelection(BaseModel):
    sample_items: bool = False
    outfits: bool = False
    planner: bool = False
    wear_history: bool = False
    preferences: bool = False
    all_garments: bool = False
    everything: bool = False


class EraseExecuteRequest(EraseSelection):
    confirm: Literal["ERASE"]
