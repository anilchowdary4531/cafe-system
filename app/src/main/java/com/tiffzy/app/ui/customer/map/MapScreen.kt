package com.tiffzy.app.ui.customer.map

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Bundle
import android.util.Log
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.material.icons.filled.MyLocation
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Remove
import androidx.compose.material.icons.filled.Restaurant
import androidx.compose.material.icons.filled.Star
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.viewmodel.compose.viewModel
import kotlinx.coroutines.launch
import com.tiffzy.app.data.model.Restaurant
import com.tiffzy.app.ui.components.TiffzyTopBar
import com.tiffzy.app.ui.customer.home.HomeViewModel
import com.tiffzy.app.ui.theme.Dimens
import com.tiffzy.app.utils.LocationHelper
import org.maplibre.android.camera.CameraPosition
import org.maplibre.android.camera.CameraUpdateFactory
import org.maplibre.android.geometry.LatLng
import org.maplibre.android.location.LocationComponentActivationOptions
import org.maplibre.android.location.modes.CameraMode
import org.maplibre.android.location.modes.RenderMode
import org.maplibre.android.maps.MapLibreMap
import org.maplibre.android.maps.MapView
import org.maplibre.android.maps.Style
import org.maplibre.android.annotations.MarkerOptions

private const val TAG = "TiffzyMap"
private const val MAP_STYLE_URL = "https://tiles.openfreemap.org/styles/liberty"

// Test marker coordinates specified in requirements
private const val TEST_RESTAURANT_LAT = 12.9716
private const val TEST_RESTAURANT_LNG = 77.5946
private const val TEST_RESTAURANT_NAME = "Tiffzy Test Restaurant"

data class MapSelectedRestaurant(
    val id: String,
    val name: String,
    val address: String,
    val cuisine: String?,
    val rating: Double?,
    val slug: String?,
    val isTest: Boolean = false
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MapScreen(
    onBack: () -> Unit,
    onRestaurantClick: (String) -> Unit,
    homeViewModel: HomeViewModel = viewModel()
) {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val homeUiState by homeViewModel.uiState.collectAsState()

    var mapLibreMap by remember { mutableStateOf<MapLibreMap?>(null) }
    var selectedRestaurant by remember { mutableStateOf<MapSelectedRestaurant?>(null) }
    var isMapLoaded by remember { mutableStateOf(false) }
    var mapErrorMessage by remember { mutableStateOf<String?>(null) }
    var styleReloadTrigger by remember { mutableIntStateOf(0) }
    val markerRestaurantMap = remember { mutableMapOf<Long, Restaurant>() }

    val mapView = remember {
        MapView(context).apply {
            onCreate(Bundle())
            addOnDidFailLoadingMapListener { errorMessage ->
                Log.e(TAG, "MapLibre failed loading map: $errorMessage")
                isMapLoaded = false
                mapErrorMessage = "Unable to load map tiles. Please check your internet connection and retry."
            }
        }
    }

    // Permission launcher for user location button
    val permissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { permissions ->
        val granted = permissions.values.any { it }
        if (granted) {
            Log.d(TAG, "Location permission granted by user")
            enableLocationComponent(context, mapLibreMap)
            moveToUserLocation(context, mapLibreMap)
        } else {
            Log.w(TAG, "Location permission denied by user")
            Toast.makeText(context, "Location permission is required to show your current location.", Toast.LENGTH_SHORT).show()
        }
    }

    // Manage MapView Lifecycle (including initial state if already STARTED/RESUMED)
    DisposableEffect(lifecycleOwner, mapView) {
        val currentState = lifecycleOwner.lifecycle.currentState
        if (currentState.isAtLeast(Lifecycle.State.STARTED)) {
            mapView.onStart()
        }
        if (currentState.isAtLeast(Lifecycle.State.RESUMED)) {
            mapView.onResume()
        }

        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_START -> mapView.onStart()
                Lifecycle.Event.ON_RESUME -> mapView.onResume()
                Lifecycle.Event.ON_PAUSE -> mapView.onPause()
                Lifecycle.Event.ON_STOP -> mapView.onStop()
                Lifecycle.Event.ON_DESTROY -> mapView.onDestroy()
                else -> {}
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose {
            lifecycleOwner.lifecycle.removeObserver(observer)
            try {
                mapView.onPause()
                mapView.onStop()
                mapView.onDestroy()
            } catch (e: Exception) {
                Log.e(TAG, "Error destroying MapView", e)
            }
        }
    }

    // Initialize MapLibreMap once
    LaunchedEffect(mapView) {
        Log.i(TAG, "Initializing MapLibre MapView...")
        mapView.getMapAsync { map ->
            mapLibreMap = map
            map.uiSettings.apply {
                isZoomGesturesEnabled = true
                isScrollGesturesEnabled = true
                isRotateGesturesEnabled = true
                isTiltGesturesEnabled = true
            }
            map.cameraPosition = CameraPosition.Builder()
                .target(LatLng(TEST_RESTAURANT_LAT, TEST_RESTAURANT_LNG))
                .zoom(13.5)
                .build()

            map.setOnMarkerClickListener { marker ->
                Log.d(TAG, "Marker clicked: ${marker.title} at ${marker.position}")
                val isTest = marker.title == TEST_RESTAURANT_NAME
                val realRestaurant = markerRestaurantMap[marker.id]
                selectedRestaurant = MapSelectedRestaurant(
                    id = marker.id.toString(),
                    name = realRestaurant?.name ?: marker.title ?: "Restaurant",
                    address = realRestaurant?.let {
                        listOfNotNull(it.addressLine1, it.city, it.state)
                            .filter { part -> part.isNotBlank() }
                            .joinToString(", ")
                            .ifEmpty { "Tiffzy Partner Outlet" }
                    } ?: marker.snippet ?: "OpenStreetMap Location",
                    cuisine = if (isTest) "Test Cuisine" else "Multi-Cuisine",
                    rating = if (isTest) 5.0 else 4.5,
                    slug = realRestaurant?.slug ?: marker.title?.lowercase()?.replace(" ", "-"),
                    isTest = isTest
                )
                true
            }

            map.addOnMapClickListener {
                selectedRestaurant = null
                true
            }
        }
    }

    // Load or reload map style cleanly
    LaunchedEffect(mapLibreMap, styleReloadTrigger) {
        val map = mapLibreMap ?: return@LaunchedEffect
        isMapLoaded = false
        mapErrorMessage = null
        Log.i(TAG, "Setting MapLibre style: $MAP_STYLE_URL")
        map.setStyle(Style.Builder().fromUri(MAP_STYLE_URL)) { _ ->
            Log.i(TAG, "MapLibre style loaded successfully")
            isMapLoaded = true
            mapErrorMessage = null
            enableLocationComponent(context, map)
        }
    }

    // Keep marker rendering independent from basemap loading and update when restaurants load
    LaunchedEffect(mapLibreMap, homeUiState) {
        val map = mapLibreMap ?: return@LaunchedEffect
        @Suppress("DEPRECATION")
        map.clear()
        markerRestaurantMap.clear()
        addTestMarker(map)
        val realRestaurants = (homeUiState as? com.tiffzy.app.ui.customer.home.HomeUiState.Success)?.restaurants ?: emptyList()
        addRealRestaurantMarkers(map, realRestaurants, markerRestaurantMap)
    }

    Scaffold(
        topBar = {
            TiffzyTopBar(
                title = "Restaurant Map",
                subtitle = "Explore Nearby Outlets",
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(
                            imageVector = Icons.AutoMirrored.Filled.ArrowBack,
                            contentDescription = "Back"
                        )
                    }
                }
            )
        },
        floatingActionButton = {
            Column(
                horizontalAlignment = Alignment.End,
                verticalArrangement = Arrangement.spacedBy(10.dp),
                modifier = Modifier.padding(bottom = if (selectedRestaurant != null) 140.dp else 16.dp)
            ) {
                SmallFloatingActionButton(
                    onClick = {
                        mapLibreMap?.let { map ->
                            map.animateCamera(CameraUpdateFactory.zoomIn())
                        }
                    },
                    containerColor = Color.White,
                    contentColor = Color(0xFF111111)
                ) {
                    Icon(Icons.Default.Add, contentDescription = "Zoom In")
                }
                SmallFloatingActionButton(
                    onClick = {
                        mapLibreMap?.let { map ->
                            map.animateCamera(CameraUpdateFactory.zoomOut())
                        }
                    },
                    containerColor = Color.White,
                    contentColor = Color(0xFF111111)
                ) {
                    Icon(Icons.Default.Remove, contentDescription = "Zoom Out")
                }
                FloatingActionButton(
                    onClick = {
                        val hasFine = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                        val hasCoarse = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
                        if (hasFine || hasCoarse) {
                            enableLocationComponent(context, mapLibreMap)
                            moveToUserLocation(context, mapLibreMap)
                        } else {
                            permissionLauncher.launch(
                                arrayOf(
                                    Manifest.permission.ACCESS_FINE_LOCATION,
                                    Manifest.permission.ACCESS_COARSE_LOCATION
                                )
                            )
                        }
                    },
                    containerColor = MaterialTheme.colorScheme.primary,
                    contentColor = Color.White
                ) {
                    Icon(Icons.Default.MyLocation, contentDescription = "My Location")
                }
            }
        }
    ) { innerPadding ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
        ) {
            // Main MapView Container
            AndroidView(
                factory = { mapView },
                modifier = Modifier.fillMaxSize()
            )

            // Loading indicator overlay until map style is loaded
            if (!isMapLoaded && mapErrorMessage == null) {
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .background(MaterialTheme.colorScheme.background.copy(alpha = 0.7f)),
                    contentAlignment = Alignment.Center
                ) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        CircularProgressIndicator(color = MaterialTheme.colorScheme.primary)
                        Spacer(modifier = Modifier.height(16.dp))
                        Text(
                            text = "Loading Map...",
                            style = MaterialTheme.typography.bodyMedium,
                            fontWeight = FontWeight.Bold
                        )
                    }
                }
            }

            // Error Message Overlay with Retry if style/tile loading fails
            mapErrorMessage?.let { error ->
                Card(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(16.dp)
                        .align(Alignment.TopCenter),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.errorContainer)
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(14.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Text(
                            text = error,
                            modifier = Modifier.weight(1f).padding(end = 12.dp),
                            color = MaterialTheme.colorScheme.onErrorContainer,
                            style = MaterialTheme.typography.bodySmall,
                            fontWeight = FontWeight.Medium
                        )
                        Button(
                            onClick = { styleReloadTrigger++ },
                            colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.primary),
                            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp)
                        ) {
                            Icon(Icons.Default.Refresh, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(modifier = Modifier.width(4.dp))
                            Text("Retry", fontWeight = FontWeight.Bold)
                        }
                    }
                }
            }

            // Selected Restaurant Info Card / Bottom Sheet
            selectedRestaurant?.let { restaurant ->
                Card(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(16.dp)
                        .align(Alignment.BottomCenter),
                    shape = RoundedCornerShape(16.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                    elevation = CardDefaults.cardElevation(defaultElevation = 8.dp)
                ) {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(16.dp)
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Icon(
                                imageVector = Icons.Default.Restaurant,
                                contentDescription = null,
                                tint = MaterialTheme.colorScheme.primary,
                                modifier = Modifier.size(24.dp)
                            )
                            Spacer(modifier = Modifier.width(8.dp))
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = restaurant.name,
                                    style = MaterialTheme.typography.titleMedium,
                                    fontWeight = FontWeight.Bold
                                )
                                if (restaurant.isTest) {
                                    Text(
                                        text = "TEST RESTAURANT MARKER (NOT IN DB)",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = MaterialTheme.colorScheme.secondary,
                                        fontWeight = FontWeight.ExtraBold
                                    )
                                } else {
                                    Text(
                                        text = restaurant.address,
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                }
                            }
                            restaurant.rating?.let { rating ->
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    modifier = Modifier
                                        .background(
                                            MaterialTheme.colorScheme.primaryContainer,
                                            RoundedCornerShape(6.dp)
                                        )
                                        .padding(horizontal = 6.dp, vertical = 2.dp)
                                ) {
                                    Icon(
                                        Icons.Default.Star,
                                        contentDescription = null,
                                        tint = MaterialTheme.colorScheme.primary,
                                        modifier = Modifier.size(14.dp)
                                    )
                                    Spacer(modifier = Modifier.width(2.dp))
                                    Text(
                                        text = "$rating",
                                        style = MaterialTheme.typography.labelSmall,
                                        fontWeight = FontWeight.Bold
                                    )
                                }
                            }
                        }

                        Spacer(modifier = Modifier.height(12.dp))

                        Button(
                            onClick = {
                                if (restaurant.isTest) {
                                    Toast.makeText(
                                        context,
                                        "Tiffzy Test Restaurant marker clicked! (Latitude: $TEST_RESTAURANT_LAT, Longitude: $TEST_RESTAURANT_LNG)",
                                        Toast.LENGTH_LONG
                                    ).show()
                                } else if (!restaurant.slug.isNullOrEmpty()) {
                                    onRestaurantClick(restaurant.slug)
                                } else {
                                    Toast.makeText(context, "Opening menu...", Toast.LENGTH_SHORT).show()
                                }
                            },
                            modifier = Modifier.fillMaxWidth(),
                            colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.primary)
                        ) {
                            Text(
                                text = if (restaurant.isTest) "Test Marker Info" else "View Menu & Order",
                                fontWeight = FontWeight.Bold
                            )
                        }
                    }
                }
            }
        }
    }
}

/**
 * Add requirement test restaurant marker at (12.9716, 77.5946)
 */
private fun addTestMarker(map: MapLibreMap) {
    try {
        val testPosition = LatLng(TEST_RESTAURANT_LAT, TEST_RESTAURANT_LNG)
        val markerOptions = MarkerOptions()
            .position(testPosition)
            .title(TEST_RESTAURANT_NAME)
            .snippet("Test Marker Lat: $TEST_RESTAURANT_LAT, Lng: $TEST_RESTAURANT_LNG")

        map.addMarker(markerOptions)
        Log.i(TAG, "Added test restaurant marker: '$TEST_RESTAURANT_NAME' at ($TEST_RESTAURANT_LAT, $TEST_RESTAURANT_LNG)")
    } catch (e: Exception) {
        Log.e(TAG, "Error adding test restaurant marker", e)
    }
}

/**
 * Add real restaurants retrieved from backend API
 */
private fun addRealRestaurantMarkers(
    map: MapLibreMap,
    restaurants: List<Restaurant>,
    markerRestaurantMap: MutableMap<Long, Restaurant>
) {
    try {
        var addedCount = 0
        restaurants.forEachIndexed { index, restaurant ->
            val hasCoords = restaurant.latitude != null &&
                restaurant.longitude != null &&
                restaurant.latitude != 0.0 &&
                restaurant.longitude != 0.0
            val lat = if (hasCoords) restaurant.latitude!! else TEST_RESTAURANT_LAT + (0.008 * (index + 1))
            val lng = if (hasCoords) restaurant.longitude!! else TEST_RESTAURANT_LNG + (0.008 * (index + 1))

            @Suppress("DEPRECATION")
            val marker = map.addMarker(
                MarkerOptions()
                    .position(LatLng(lat, lng))
                    .title(restaurant.name)
                    .snippet(restaurant.addressLine1 ?: restaurant.city ?: "Tiffzy Partner Outlet")
            )
            markerRestaurantMap[marker.id] = restaurant
            addedCount++
        }
        Log.i(TAG, "Added $addedCount real restaurant markers to MapLibre map")
    } catch (e: Exception) {
        Log.e(TAG, "Error adding real restaurant markers", e)
    }
}

/**
 * Enable user location puck when location permission is granted and style is loaded
 */
private fun enableLocationComponent(context: Context, map: MapLibreMap?) {
    if (map == null) return
    val style = map.style ?: return
    if (!style.isFullyLoaded) return
    val hasFine = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
    val hasCoarse = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
    if (!hasFine && !hasCoarse) return

    try {
        val locationComponent = map.locationComponent
        if (!locationComponent.isLocationComponentActivated) {
            locationComponent.activateLocationComponent(
                LocationComponentActivationOptions.builder(context, style).build()
            )
        }
        @Suppress("MissingPermission")
        locationComponent.isLocationComponentEnabled = true
        locationComponent.cameraMode = CameraMode.NONE
        locationComponent.renderMode = RenderMode.COMPASS
    } catch (e: Exception) {
        Log.w(TAG, "Could not activate location component", e)
    }
}

/**
 * Move map camera to user location
 */
private fun moveToUserLocation(context: Context, map: MapLibreMap?) {
    if (map == null) return
    val locationHelper = LocationHelper(context)
    kotlinx.coroutines.MainScope().launch {
        val loc = locationHelper.getCurrentLocation()
        if (loc != null) {
            val userPos = LatLng(loc.latitude, loc.longitude)
            map.animateCamera(CameraUpdateFactory.newLatLngZoom(userPos, 14.0))
            Log.i(TAG, "Moved map camera to user location: ${loc.latitude}, ${loc.longitude}")
        } else {
            Log.w(TAG, "Could not fetch user location, centering on default Bangalore test marker")
            map.animateCamera(CameraUpdateFactory.newLatLngZoom(LatLng(TEST_RESTAURANT_LAT, TEST_RESTAURANT_LNG), 14.0))
        }
    }
}
