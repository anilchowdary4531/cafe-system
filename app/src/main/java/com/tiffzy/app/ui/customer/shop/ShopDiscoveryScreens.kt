package com.tiffzy.app.ui.customer.shop

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Store
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ShopDiscoveryScreen(
    viewModel: ShopDiscoveryViewModel,
    onBack: () -> Unit,
    onShopClick: (Int) -> Unit
) {
    val state by viewModel.uiState.collectAsState()

    LaunchedEffect(Unit) {
        viewModel.loadCategories()
        viewModel.loadShops()
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Nearby Retail Shops", fontWeight = FontWeight.Bold) },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                }
            )
        }
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            OutlinedTextField(
                value = state.searchQuery,
                onValueChange = { viewModel.updateSearchQuery(it) },
                modifier = Modifier.fillMaxWidth(),
                placeholder = { Text("Search retail shops...") },
                leadingIcon = { Icon(Icons.Default.Search, contentDescription = null) },
                singleLine = true
            )

            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                item {
                    FilterChip(
                        selected = state.selectedCategoryId == null,
                        onClick = { viewModel.selectCategory(null) },
                        label = { Text("All") }
                    )
                }
                items(state.categories) { cat ->
                    FilterChip(
                        selected = state.selectedCategoryId == cat.id,
                        onClick = { viewModel.selectCategory(cat.id) },
                        label = { Text(cat.name) }
                    )
                }
            }

            when {
                state.isLoadingShops -> {
                    Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                        CircularProgressIndicator()
                    }
                }
                state.shopsError != null -> {
                    Column(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Text(state.shopsError ?: "Error loading shops", color = MaterialTheme.colorScheme.error)
                        Button(onClick = { viewModel.loadShops() }) { Text("Retry") }
                    }
                }
                state.shops.isEmpty() -> {
                    Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                        Text("No nearby approved retail shops found.")
                    }
                }
                else -> {
                    LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        items(state.shops, key = { it.id }) { shop ->
                            Card(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clickable { onShopClick(shop.id) }
                            ) {
                                Column(
                                    modifier = Modifier.padding(14.dp),
                                    verticalArrangement = Arrangement.spacedBy(6.dp)
                                ) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Row(verticalAlignment = Alignment.CenterVertically) {
                                            Icon(Icons.Default.Store, contentDescription = null)
                                            Spacer(Modifier.width(8.dp))
                                            Column {
                                                Text(shop.shopName, fontWeight = FontWeight.Bold)
                                                Text(
                                                    shop.category?.name ?: "Retail Store",
                                                    style = MaterialTheme.typography.bodySmall
                                                )
                                            }
                                        }
                                        if (shop.distanceKm != null) {
                                            Text("${shop.distanceKm} km", fontWeight = FontWeight.Bold)
                                        }
                                    }
                                    shop.address?.let { addr ->
                                        Row(verticalAlignment = Alignment.CenterVertically) {
                                            Icon(Icons.Default.LocationOn, contentDescription = null, modifier = Modifier.size(14.dp))
                                            Spacer(Modifier.width(4.dp))
                                            Text("${addr.addressLine1}, ${addr.city}", style = MaterialTheme.typography.bodySmall)
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ShopCatalogueScreen(
    shopId: Int,
    viewModel: ShopDiscoveryViewModel,
    onBack: () -> Unit,
    onProductClick: (Int) -> Unit
) {
    val state by viewModel.uiState.collectAsState()

    LaunchedEffect(shopId) {
        viewModel.loadShopProducts(shopId)
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(state.currentShop?.shopName ?: "Shop Products", fontWeight = FontWeight.Bold) },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                }
            )
        }
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            OutlinedTextField(
                value = state.productQuery,
                onValueChange = { viewModel.loadShopProducts(shopId, query = it) },
                modifier = Modifier.fillMaxWidth(),
                placeholder = { Text("Search products in this shop...") },
                leadingIcon = { Icon(Icons.Default.Search, contentDescription = null) },
                singleLine = true
            )

            Row(verticalAlignment = Alignment.CenterVertically) {
                Checkbox(
                    checked = state.inStockOnly,
                    onCheckedChange = { viewModel.loadShopProducts(shopId, inStockOnly = it) }
                )
                Text("In Stock Only")
            }

            when {
                state.isLoadingProducts -> {
                    Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                        CircularProgressIndicator()
                    }
                }
                state.productsError != null -> {
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Text(state.productsError ?: "Failed to load products", color = MaterialTheme.colorScheme.error)
                        Button(onClick = { viewModel.loadShopProducts(shopId) }) { Text("Retry") }
                    }
                }
                state.products.isEmpty() -> {
                    Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                        Text("No products found in this shop.")
                    }
                }
                else -> {
                    LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        items(state.products, key = { it.id }) { product ->
                            Card(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clickable { onProductClick(product.id) }
                            ) {
                                Column(
                                    modifier = Modifier.padding(14.dp),
                                    verticalArrangement = Arrangement.spacedBy(4.dp)
                                ) {
                                    Text(product.productName, fontWeight = FontWeight.Bold)
                                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                        Text("₹${product.sellingPrice} / ${product.unit}", fontWeight = FontWeight.Bold)
                                        if (product.mrp != null) {
                                            Text("₹${product.mrp}", textDecoration = TextDecoration.LineThrough)
                                        }
                                    }
                                    Text(
                                        text = if (product.isPurchasable) "In Stock (${product.availableQuantity} ${product.unit})" else "Out of Stock",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = if (product.isPurchasable) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.error
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ShopProductDetailScreen(
    shopId: Int,
    productId: Int,
    viewModel: ShopDiscoveryViewModel,
    onBack: () -> Unit
) {
    val state by viewModel.uiState.collectAsState()

    LaunchedEffect(shopId, productId) {
        viewModel.loadProductDetail(shopId, productId)
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(state.selectedProduct?.productName ?: "Product Details", fontWeight = FontWeight.Bold) },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                }
            )
        }
    ) { padding ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .padding(16.dp)
        ) {
            when {
                state.isLoadingProductDetail -> CircularProgressIndicator(modifier = Modifier.align(Alignment.Center))
                state.productDetailError != null -> Text(
                    state.productDetailError ?: "Error",
                    color = MaterialTheme.colorScheme.error
                )
                state.selectedProduct != null -> {
                    val p = state.selectedProduct!!
                    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text(p.productName, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                        if (!p.brand.isNullOrBlank()) Text("Brand: ${p.brand}")
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            Text("₹${p.sellingPrice} / ${p.unit}", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                            if (p.mrp != null) Text("MRP ₹${p.mrp}", textDecoration = TextDecoration.LineThrough)
                        }
                        Text(
                            if (p.isPurchasable) "Available: ${p.availableQuantity} ${p.unit}" else "Out of Stock",
                            color = if (p.isPurchasable) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.error,
                            fontWeight = FontWeight.Bold
                        )
                        if (!p.description.isNullOrBlank()) {
                            Text(p.description)
                        }
                    }
                }
            }
        }
    }
}
