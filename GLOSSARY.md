# Pataa

Pataa helps a delivery driver cover the last few hundred metres to a home. The owner records a walk from a findable spot to their door once. After that, a voice agent calls drivers and guides them using that walk.

## Places and routes

**Owner**:
The signed-in person who records Places and asks Pataa to guide drivers to them.
_Avoid_: User (too generic), customer, homeowner

**Place**:
A destination an Owner wants drivers to reach, such as a flat, an office or a parent's home. It has a final pin, an opening language and delivery notes.
_Avoid_: Address, home, location, spatial index

**Route**:
An ordered walk from a Start to a Place's door, made of Waypoints. A Place may have several Routes.
_Avoid_: Path, directions, trail

**Start**:
The first Waypoint of a Route. It is a spot a driver can already reach with ordinary maps, such as a society gate or a main-road turn.
_Avoid_: Origin, entry point

**Waypoint**:
One step along a Route. It has a photo, a label, an instruction and a visual description. Coordinates are optional because indoor steps such as "press lift button 7" have none.
_Avoid_: Landmark (that is what a Waypoint often shows, not the Waypoint itself), checkpoint, node, frame

**Capture**:
One in-app recording session in which the Owner walks the Route. Candidate Waypoints are drawn from it.
_Avoid_: Video, upload, recording

## Guiding

**Driver**:
The person trying to reach a Place, usually a delivery rider. Pataa calls them on the Owner's behalf.
_Avoid_: Rider, caller, delivery person

**Guidance call**:
A phone call in which the agent guides one Driver to one Place.
_Avoid_: Session, conversation

**Locating**:
Working out which Waypoint a Driver is at or nearest to. It uses what the Driver says they can see, plus any named spot they mention.
_Avoid_: Tracking, positioning
