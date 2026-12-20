package com.tiffzy.app.ui.customer.home

import androidx.compose.animation.core.animateDpAsState
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowForward
import androidx.compose.material.icons.filled.*
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.rememberVectorPainter
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import kotlinx.coroutines.delay
import com.tiffzy.app.data.model.BannerResponse
import coil.compose.AsyncImage
import com.tiffzy.app.R
import com.tiffzy.app.ui.auth.AuthUiState
import com.tiffzy.app.ui.auth.AuthViewModel
import com.tiffzy.app.ui.components.*
import com.tiffzy.app.ui.theme.Dimens
import com.tiffzy.app.ui.theme.TiffzyOrange
import com.tiffzy.app.utils.ImageUtils

data class CategoryItemData(
    val name: String,
    val imageUrl: String? = null
)

@Composable
fun getCategoryIcon(name: String): ImageVector {
    return when (name.lowercase()) {
        "all" -> Icons.Outlined.Restaurant
        "pizza" -> Icons.Outlined.LocalPizza
        "burger" -> Icons.Outlined.LunchDining
        "biryani", "briyani", "rice", "sweek hot briyani" -> Icons.Outlined.RiceBowl
        "drinks", "beverages", "cool drinks", "cool beverages" -> Icons.Outlined.LocalDrink
        "coffee", "hot beverages", "cofee" -> Icons.Outlined.Coffee
        "dessert", "desserts", "cake", "sweet" -> Icons.Outlined.Cake
        "fast food", "sandwich", "fries", "french fries" -> Icons.Outlined.Fastfood
        "ice cream" -> Icons.Outlined.Icecream
        "soup", "soups" -> Icons.Outlined.SoupKitchen
        "food" -> Icons.Outlined.DinnerDining
        else -> Icons.Outlined.Restaurant
    }
}

@Composable
fun HomeScreen(
    onLogout: () -> Unit,
    onChangeLocation: () -> Unit,
    onRestaurantClick: (String) -> Unit,
    onViewProfile: () -> Unit,
    onNotificationsClick: () -> Unit,
    onScanClick: () -> Unit,
    onSearchClick: () -> Unit = {},
    onMapClick: () -> Unit = {},
    onDeleteAccount: () -> Unit = {},
    onNavigateToWeb: (String, String) -> Unit = { _, _ -> },
    locationName: String? = null,
    viewModel: HomeViewModel = viewModel(),
    authViewModel: AuthViewModel = viewModel()
) {
    val uiState by viewModel.uiState.collectAsState()
    val authState by authViewModel.uiState.collectAsState()
    val cartItems by com.tiffzy.app.data.repository.CartRepository.getInstance().cartItems.collectAsState()
    var selectedCategory by remember { mutableStateOf("All") }

    LaunchedEffect(authState) {
        if (authState is AuthUiState.Idle) {
            onLogout()
        }
    }

    Scaffold(
        topBar = {
            TiffzyHomeHeader(
                locationName = locationName,
                onLocationClick = onChangeLocation,
                onProfileClick = onViewProfile,
                onSearchClick = onSearchClick,
                onScanClick = onScanClick,
                userName = authViewModel.name
            )
        },
        containerColor = MaterialTheme.colorScheme.background,
        contentWindowInsets = WindowInsets(0, 0, 0, 0)
    ) { innerPadding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .background(MaterialTheme.colorScheme.background)
                .padding(top = innerPadding.calculateTopPadding())
        ) {
            when (val state = uiState) {
                is HomeUiState.Loading -> {
                    TiffzyLoadingIndicator()
                }
                is HomeUiState.Success -> {
                    val restaurantImageMap = remember(state.items) {
                        state.items
                            .filter { !it.image.isNullOrBlank() }
                            .groupBy { it.restaurant.slug }
                            .mapValues { (_, items) -> items.firstOrNull()?.image }
                    }
                    LazyColumn(
                        modifier = Modifier.fillMaxSize(),
                        verticalArrangement = Arrangement.spacedBy(16.dp),
                        contentPadding = PaddingValues(top = 6.dp, bottom = 20.dp)
                    ) {
                        // 1. Promo Banner Slider
                        item {
                            PromoBannerSlider(
                                banners = state.banners,
                                onBannerClick = { actionUrl: String? ->
                                    if (actionUrl != null) {
                                        if (actionUrl.startsWith("/")) {
                                            onRestaurantClick(actionUrl.substringAfterLast("/"))
                                        } else {
                                            onNavigateToWeb("Promotion", actionUrl)
                                        }
                                    }
                                },
                                modifier = Modifier.padding(horizontal = Dimens.PaddingMedium)
                            )
                        }

                        // 2. Popular Categories (Circles with selected state)
                        item {
                            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                SectionHeader(
                                    title = "Popular Categories",
                                    modifier = Modifier.padding(horizontal = Dimens.PaddingMedium)
                                )
                                LazyRow(
                                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                                    contentPadding = PaddingValues(horizontal = Dimens.PaddingMedium)
                                ) {
                                    item {
                                        HomeScreenCategoryItem(
                                            category = CategoryItemData("All", null),
                                            isSelected = selectedCategory.equals("All", ignoreCase = true)
                                        ) {
                                            selectedCategory = "All"
                                            viewModel.search("")
                                        }
                                    }
                                    items(state.categories) { category ->
                                        HomeScreenCategoryItem(
                                            category = CategoryItemData(category.name, category.imageUrl),
                                            isSelected = selectedCategory.equals(category.name, ignoreCase = true)
                                        ) {
                                            selectedCategory = category.name
                                            viewModel.search(category.name)
                                        }
                                    }
                                }
                            }
                        }

                        // 3. Restaurants Near You or Top Restaurants
                        if (state.nearbyRestaurants.isNotEmpty()) {
                            item {
                                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                    SectionHeader(
                                        title = "Restaurants Near You",
                                        actionText = "Map View",
                                        actionIcon = Icons.Outlined.Map,
                                        onActionClick = onMapClick,
                                        modifier = Modifier.padding(horizontal = Dimens.PaddingMedium)
                                    )
                                    LazyRow(
                                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                                        contentPadding = PaddingValues(horizontal = Dimens.PaddingMedium)
                                    ) {
                                        items(state.nearbyRestaurants) { restaurant ->
                                            TiffzyNearbyRestaurantCard(
                                                restaurant = restaurant,
                                                onClick = { onRestaurantClick(restaurant.slug) },
                                                fallbackImageUrl = restaurantImageMap[restaurant.slug]
                                            )
                                        }
                                    }
                                }
                            }
                        } else if (state.restaurants.isNotEmpty()) {
                            item {
                                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                    SectionHeader(
                                        title = "Top Restaurants",
                                        actionText = "Map View",
                                        actionIcon = Icons.Outlined.Map,
                                        onActionClick = onMapClick,
                                        modifier = Modifier.padding(horizontal = Dimens.PaddingMedium)
                                    )
                                    LazyRow(
                                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                                        contentPadding = PaddingValues(horizontal = Dimens.PaddingMedium)
                                    ) {
                                        items(state.restaurants.take(5)) { restaurant ->
                                            TiffzyRestaurantSmallCard(
                                                restaurant = restaurant,
                                                onClick = { onRestaurantClick(restaurant.slug) },
                                                fallbackImageUrl = restaurantImageMap[restaurant.slug]
                                            )
                                        }
                                    }
                                }
                            }
                        }

                        // 4. Main Feed (Explore) - Grouped by Category with Horizontal Scroll
                        if (state.groupedItems.isNotEmpty()) {
                            state.groupedItems.forEach { (category, categoryItems) ->
                                item {
                                    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                        SectionHeader(
                                            title = category,
                                            actionText = "View All",
                                            onActionClick = { viewModel.search(category) },
                                            modifier = Modifier.padding(horizontal = Dimens.PaddingMedium)
                                        )
                                        LazyRow(
                                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                                            contentPadding = PaddingValues(horizontal = Dimens.PaddingMedium)
                                        ) {
                                            items(categoryItems) { item ->
                                                val inCartQty = cartItems.find { it.menuItem.id == item.id }?.quantity ?: 0
                                                TiffzyDiscoveryItemCard(
                                                    item = item,
                                                    onClick = { onRestaurantClick(item.restaurant.slug) },
                                                    onAddClick = { viewModel.addToCart(item) },
                                                    quantity = inCartQty,
                                                    onIncrease = { com.tiffzy.app.data.repository.CartRepository.getInstance().increaseQuantity(item.id) },
                                                    onDecrease = { com.tiffzy.app.data.repository.CartRepository.getInstance().decreaseQuantity(item.id) },
                                                    modifier = Modifier.width(152.dp)
                                                )
                                            }
                                        }
                                    }
                                }
                            }
                        } else if (state.items.isNotEmpty()) {
                            // Grid fallback if grouping fails but items exist
                            item {
                                SectionHeader(
                                    title = "Explore Dishes",
                                    modifier = Modifier.padding(horizontal = Dimens.PaddingMedium)
                                )
                            }
                            val chunkedItems = state.items.chunked(2)
                            items(chunkedItems) { rowItems ->
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .padding(horizontal = Dimens.PaddingMedium),
                                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                                ) {
                                    rowItems.forEach { item ->
                                        val inCartQty = cartItems.find { it.menuItem.id == item.id }?.quantity ?: 0
                                        Box(modifier = Modifier.weight(1f)) {
                                            TiffzyDiscoveryItemCard(
                                                item = item,
                                                onClick = { onRestaurantClick(item.restaurant.slug) },
                                                onAddClick = { viewModel.addToCart(item) },
                                                quantity = inCartQty,
                                                onIncrease = { com.tiffzy.app.data.repository.CartRepository.getInstance().increaseQuantity(item.id) },
                                                onDecrease = { com.tiffzy.app.data.repository.CartRepository.getInstance().decreaseQuantity(item.id) }
                                            )
                                        }
                                    }
                                    if (rowItems.size == 1) Spacer(modifier = Modifier.weight(1f))
                                }
                            }
                        } else if (state.restaurants.isNotEmpty()) {
                            // Fallback to restaurants if no items
                            item {
                                SectionHeader(
                                    title = "Explore Restaurants",
                                    modifier = Modifier.padding(horizontal = Dimens.PaddingMedium)
                                )
                            }

                            items(state.restaurants) { restaurant ->
                                Box(modifier = Modifier.padding(horizontal = Dimens.PaddingMedium)) {
                                    TiffzyRestaurantCard(
                                        restaurant = restaurant,
                                        onClick = { onRestaurantClick(restaurant.slug) },
                                        fallbackImageUrl = restaurantImageMap[restaurant.slug]
                                    )
                                }
                            }
                        } else {
                            item {
                                TiffzyEmptyState(
                                    message = if (state.isSearching) {
                                        "No dishes or restaurants matched your filter."
                                    } else {
                                        "No restaurants available in this area right now."
                                    },
                                    actionLabel = if (state.isSearching) "Show All" else "Retry",
                                    onAction = {
                                        if (state.isSearching) {
                                            viewModel.search("")
                                        } else {
                                            viewModel.loadRestaurants()
                                        }
                                    },
                                    modifier = Modifier.padding(vertical = 32.dp)
                                )
                            }
                        }

                        // Footer
                        item {
                            Spacer(modifier = Modifier.height(Dimens.PaddingMedium))
                            TiffzyFooter(
                                onAboutUsClick = { onNavigateToWeb("About Us", "https://www.tiffzy.com/about-us") },
                                onContactUsClick = { onNavigateToWeb("Contact Us", "https://www.tiffzy.com/contact-us") },
                                onHelpCenterClick = { onNavigateToWeb("Help Center", "https://www.tiffzy.com/help-center") },
                                onTermsClick = { onNavigateToWeb("Terms", "https://www.tiffzy.com/terms") },
                                onPrivacyClick = { onNavigateToWeb("Privacy", "https://www.tiffzy.com/privacy") },
                                onRefundPolicyClick = { onNavigateToWeb("Refund Policy", "https://www.tiffzy.com/refund-policy") },
                                onQrOrderingClick = { onNavigateToWeb("QR Ordering", "https://www.tiffzy.com/qr-ordering") },
                                onPosDashboardClick = { onNavigateToWeb("POS Dashboard", "https://www.tiffzy.com/pos-dashboard") },
                                onAnalyticsClick = { onNavigateToWeb("Analytics", "https://www.tiffzy.com/analytics") },
                                onInventoryClick = { onNavigateToWeb("Inventory", "https://www.tiffzy.com/inventory") },
                                onShippingPolicyClick = { onNavigateToWeb("Shipping Policy", "https://www.tiffzy.com/shipping-policy") },
                                onLegalDisclosureClick = { onNavigateToWeb("Legal Info", "https://www.tiffzy.com/legal-disclosure") },
                                onDownloadAndroidClick = { onNavigateToWeb("Tiffzy App", "https://play.google.com/apps/testing/com.tiffzy.app") },
                                onDeleteAccountClick = onDeleteAccount
                            )
                        }
                    }
                }
                is HomeUiState.Error -> {
                    TiffzyErrorState(
                        message = state.message,
                        onRetry = { viewModel.loadRestaurants() },
                        onLogin = onLogout
                    )
                }
            }
        }
    }
}

@Composable
fun HomeScreenCategoryItem(
    category: CategoryItemData,
    isSelected: Boolean = false,
    onClick: () -> Unit
) {
    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        modifier = Modifier
            .width(74.dp)
            .clip(RoundedCornerShape(12.dp))
            .clickable { onClick() }
            .padding(vertical = 4.dp)
    ) {
        Surface(
            modifier = Modifier.size(62.dp),
            shape = CircleShape,
            color = when {
                isSelected && category.imageUrl.isNullOrEmpty() -> TiffzyOrange.copy(alpha = 0.14f)
                category.imageUrl.isNullOrEmpty() -> TiffzyOrange.copy(alpha = 0.08f)
                else -> Color(0xFFF3F2F0)
            },
            border = BorderStroke(
                width = if (isSelected) 2.dp else 1.dp,
                color = if (isSelected) TiffzyOrange else Color(0xFFEAE7E2)
            ),
            shadowElevation = if (isSelected) 3.dp else 1.dp
        ) {
            Box(contentAlignment = Alignment.Center) {
                if (!category.imageUrl.isNullOrEmpty()) {
                    AsyncImage(
                        model = ImageUtils.resolveImageUrl(category.imageUrl),
                        contentDescription = category.name,
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(if (isSelected) 2.dp else 0.dp)
                            .clip(CircleShape),
                        contentScale = ContentScale.Crop,
                        error = rememberVectorPainter(getCategoryIcon(category.name)),
                        placeholder = rememberVectorPainter(getCategoryIcon(category.name))
                    )
                } else {
                    Icon(
                        imageVector = getCategoryIcon(category.name),
                        contentDescription = category.name,
                        modifier = Modifier.size(26.dp),
                        tint = TiffzyOrange
                    )
                }
            }
        }
        Spacer(modifier = Modifier.height(6.dp))
        Text(
            text = category.name,
            fontSize = 12.sp,
            fontWeight = if (isSelected) FontWeight.Bold else FontWeight.Medium,
            color = if (isSelected) TiffzyOrange else Color(0xFF1A1A1A),
            textAlign = TextAlign.Center,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
        if (isSelected) {
            Spacer(modifier = Modifier.height(3.dp))
            Box(
                modifier = Modifier
                    .width(18.dp)
                    .height(3.dp)
                    .clip(CircleShape)
                    .background(TiffzyOrange)
            )
        }
    }
}

@Composable
fun PromoBannerSlider(
    banners: List<BannerResponse>,
    onBannerClick: (String?) -> Unit,
    modifier: Modifier = Modifier
) {
    if (banners.isEmpty()) {
        // Show default banner if none from server
        PromoBanner(modifier = modifier)
        return
    }

    val pagerState = rememberPagerState(pageCount = { banners.size })

    // Auto-scroll logic
    LaunchedEffect(banners.size) {
        while (true) {
            delay(5000)
            if (banners.size > 1) {
                val nextTarget = (pagerState.currentPage + 1) % banners.size
                pagerState.animateScrollToPage(nextTarget)
            }
        }
    }

    Column(modifier = modifier) {
        HorizontalPager(
            state = pagerState,
            modifier = Modifier
                .fillMaxWidth()
                .height(168.dp)
                .clip(RoundedCornerShape(18.dp))
        ) { page ->
            val banner = banners[page]
            Card(
                modifier = Modifier
                    .fillMaxSize()
                    .clickable { onBannerClick(banner.actionUrl) },
                shape = RoundedCornerShape(18.dp),
                colors = CardDefaults.cardColors(containerColor = TiffzyOrange),
                elevation = CardDefaults.cardElevation(defaultElevation = 2.dp)
            ) {
                Box(modifier = Modifier.fillMaxSize()) {
                    AsyncImage(
                        model = ImageUtils.resolveImageUrl(banner.imageUrl),
                        contentDescription = banner.title,
                        modifier = Modifier.fillMaxSize(),
                        contentScale = ContentScale.Crop,
                        placeholder = painterResource(id = R.drawable.baked_goods_1),
                        error = painterResource(id = R.drawable.baked_goods_1)
                    )

                    if (!banner.title.isNullOrEmpty()) {
                        Box(
                            modifier = Modifier
                                .fillMaxSize()
                                .background(
                                    Brush.verticalGradient(
                                        colors = listOf(
                                            Color.Transparent,
                                            Color.Black.copy(alpha = 0.22f),
                                            Color.Black.copy(alpha = 0.75f)
                                        )
                                    )
                                )
                        )
                        Text(
                            text = banner.title,
                            modifier = Modifier
                                .align(Alignment.BottomStart)
                                .padding(16.dp),
                            fontSize = 20.sp,
                            lineHeight = 25.sp,
                            fontWeight = FontWeight.Black,
                            color = Color.White,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
            }
        }

        // Animated pill pagination indicator
        if (banners.size > 1) {
            Row(
                modifier = Modifier
                    .padding(top = 10.dp)
                    .fillMaxWidth(),
                horizontalArrangement = Arrangement.Center,
                verticalAlignment = Alignment.CenterVertically
            ) {
                repeat(banners.size) { iteration ->
                    val isSelected = pagerState.currentPage == iteration
                    val width by animateDpAsState(
                        targetValue = if (isSelected) 18.dp else 6.dp,
                        label = "bannerDotWidth"
                    )
                    Box(
                        modifier = Modifier
                            .padding(horizontal = 3.dp)
                            .height(6.dp)
                            .width(width)
                            .clip(CircleShape)
                            .background(if (isSelected) TiffzyOrange else Color(0xFFD6D6D6))
                    )
                }
            }
        }
    }
}

@Composable
fun PromoBanner(modifier: Modifier = Modifier) {
    Card(
        modifier = modifier
            .fillMaxWidth()
            .height(160.dp),
        shape = RoundedCornerShape(18.dp),
        colors = CardDefaults.cardColors(containerColor = TiffzyOrange),
        elevation = CardDefaults.cardElevation(defaultElevation = 2.dp)
    ) {
        Box(modifier = Modifier.fillMaxSize()) {
            Image(
                painter = painterResource(id = R.drawable.baked_goods_1),
                contentDescription = null,
                modifier = Modifier
                    .fillMaxHeight()
                    .fillMaxWidth(0.55f)
                    .align(Alignment.CenterEnd),
                contentScale = ContentScale.Crop
            )

            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(
                        Brush.horizontalGradient(
                            colors = listOf(
                                TiffzyOrange,
                                TiffzyOrange.copy(alpha = 0.92f),
                                Color.Transparent
                            )
                        )
                    )
            )

            Column(
                modifier = Modifier
                    .fillMaxHeight()
                    .padding(horizontal = 18.dp, vertical = 16.dp)
                    .fillMaxWidth(0.65f),
                verticalArrangement = Arrangement.SpaceBetween
            ) {
                Column {
                    Text(
                        text = "Tasty Food,\nDelivered Fast",
                        fontSize = 21.sp,
                        lineHeight = 25.sp,
                        fontWeight = FontWeight.Black,
                        color = Color.White
                    )
                    Spacer(modifier = Modifier.height(6.dp))
                    Text(
                        text = "Fresh meals from top kitchens near you.",
                        fontSize = 12.sp,
                        lineHeight = 16.sp,
                        color = Color.White.copy(alpha = 0.9f),
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis
                    )
                }
                Surface(
                    shape = RoundedCornerShape(8.dp),
                    color = Color.Black.copy(alpha = 0.85f)
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = "Explore Menu",
                            fontSize = 12.sp,
                            color = Color.White,
                            fontWeight = FontWeight.Bold
                        )
                        Spacer(modifier = Modifier.width(4.dp))
                        Icon(
                            imageVector = Icons.AutoMirrored.Filled.ArrowForward,
                            contentDescription = null,
                            tint = Color.White,
                            modifier = Modifier.size(14.dp)
                        )
                    }
                }
            }
        }
    }
}

@Composable
fun SectionHeader(
    title: String,
    actionText: String? = null,
    actionIcon: ImageVector? = null,
    onActionClick: () -> Unit = {},
    modifier: Modifier = Modifier
) {
    Row(
        modifier = modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            modifier = Modifier.weight(1f).padding(end = 8.dp)
        ) {
            Box(
                modifier = Modifier
                    .width(3.dp)
                    .height(18.dp)
                    .clip(CircleShape)
                    .background(TiffzyOrange)
            )
            Spacer(modifier = Modifier.width(8.dp))
            Text(
                text = title,
                fontSize = 18.sp,
                fontWeight = FontWeight.Bold,
                color = Color(0xFF111111),
                letterSpacing = (-0.2).sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
        if (actionText != null) {
            Row(
                modifier = Modifier
                    .clip(RoundedCornerShape(8.dp))
                    .clickable { onActionClick() }
                    .padding(horizontal = 6.dp, vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                if (actionIcon != null) {
                    Icon(
                        imageVector = actionIcon,
                        contentDescription = null,
                        tint = TiffzyOrange,
                        modifier = Modifier.size(15.dp)
                    )
                    Spacer(modifier = Modifier.width(4.dp))
                }
                Text(
                    text = actionText,
                    fontSize = 13.sp,
                    color = TiffzyOrange,
                    fontWeight = FontWeight.SemiBold
                )
            }
        }
    }
}
